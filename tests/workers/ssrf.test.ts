import { describe, expect, it } from "vitest";

import {
  classifyIpAddress,
  isBlockedIpAddress,
  isForbiddenMonitorHost,
  validateMonitorUrl,
} from "@/shared/validation/monitors";

describe("classificação pura de IPs (SSRF)", () => {
  it.each([
    ["8.8.8.8", "public"],
    ["1.1.1.1", "public"],
    ["93.184.216.34", "public"],
    ["0.0.0.0", "unspecified"],
    ["0.1.2.3", "unspecified"],
    ["10.0.0.1", "private"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["192.168.1.1", "private"],
    ["100.64.0.1", "cgnat"],
    ["100.127.255.254", "cgnat"],
    ["127.0.0.1", "loopback"],
    ["127.255.255.254", "loopback"],
    ["169.254.169.254", "link_local"],
    ["192.0.2.10", "documentation"],
    ["198.51.100.7", "documentation"],
    ["203.0.113.99", "documentation"],
    ["198.18.0.1", "benchmark"],
    ["198.19.255.254", "benchmark"],
    ["224.0.0.1", "multicast"],
    ["239.255.255.255", "multicast"],
    ["192.0.0.8", "reserved"],
    ["192.88.99.1", "reserved"],
    ["240.0.0.1", "reserved"],
    ["255.255.255.255", "reserved"],
    ["", "invalid"],
    ["256.1.1.1", "invalid"],
    ["1.2.3", "invalid"],
    ["example.com", "invalid"],
  ])("classifica IPv4 %j como %s", (address, category) => {
    expect(classifyIpAddress(address)).toBe(category);
    expect(isBlockedIpAddress(address)).toBe(category !== "public");
  });

  it.each([
    ["2606:4700:4700::1111", "public"],
    ["2001:4860:4860::8888", "public"],
    ["2a00:1450:4001:81b::200e", "public"],
    ["::", "unspecified"],
    ["::1", "loopback"],
    ["0:0:0:0:0:0:0:1", "loopback"],
    ["::ffff:127.0.0.1", "loopback"],
    ["::ffff:10.0.0.1", "private"],
    ["::ffff:192.168.1.1", "private"],
    ["::ffff:8.8.8.8", "public"],
    ["::127.0.0.1", "loopback"],
    ["64:ff9b::127.0.0.1", "loopback"],
    ["64:ff9b::10.0.0.1", "private"],
    ["64:ff9b::8.8.8.8", "public"],
    ["2002:7f00:1::", "loopback"],
    ["2002:0808:0808::", "reserved"],
    ["2001:db8::1", "documentation"],
    ["3fff::1", "documentation"],
    ["2001:2::1", "benchmark"],
    ["2001::1", "reserved"],
    ["2001:20::1", "reserved"],
    ["100::1", "reserved"],
    ["fc00::1", "private"],
    ["fd12:3456::1", "private"],
    ["fe80::1", "link_local"],
    ["febf::1", "link_local"],
    ["fec0::1", "private"],
    ["ff02::1", "multicast"],
    ["4000::1", "reserved"],
    ["1::1", "reserved"],
    ["fe80::1%eth0", "invalid"],
    [":::", "invalid"],
    ["1::2::3", "invalid"],
    ["gggg::1", "invalid"],
    ["1:2:3:4:5:6:7:8:9", "invalid"],
  ])("classifica IPv6 %j como %s", (address, category) => {
    expect(classifyIpAddress(address)).toBe(category);
    expect(isBlockedIpAddress(address)).toBe(category !== "public");
  });
});

describe("regras extras de URL monitorada", () => {
  it("normaliza host maiúsculo e ponto final do hostname", () => {
    expect(validateMonitorUrl("https://Example.COM./status?x=1#topo")).toEqual({
      ok: true,
      url: "https://example.com/status?x=1",
    });
    expect(validateMonitorUrl("https://example.com.")).toEqual({
      ok: true,
      url: "https://example.com/",
    });
  });

  it.each([
    "http://service.internal",
    "http://printer.local",
    "http://router.home.arpa",
    "http://nas.lan",
    "http://pc.localdomain",
    "http://wiki.intranet",
    "http://intranet.corp",
    "http://app.private",
    "http://metadata.goog",
    "http://metadata.google.internal",
    "http://instance-data",
    "http://localhost.localdomain",
  ])("bloqueia host local/interno/metadados %j", (input) => {
    expect(validateMonitorUrl(input).ok).toBe(false);
  });

  it("bloqueia caracteres de controle e URLs acima de 2048 caracteres", () => {
    const control = validateMonitorUrl("https://example.com/\u0000");
    expect(control.ok).toBe(false);
    if (!control.ok) {
      expect(control.message).toMatch(/caracteres inválidos/);
    }

    const newline = validateMonitorUrl("https://example.com/\nfoo");
    expect(newline.ok).toBe(false);
    if (!newline.ok) {
      expect(newline.message).toMatch(/caracteres inválidos/);
    }

    const tooLong = validateMonitorUrl(`https://example.com/${"a".repeat(2048)}`);
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.message).toMatch(/2048 caracteres/);
    }
  });

  it("identifica hosts proibidos sem fazer resolução DNS", () => {
    expect(isForbiddenMonitorHost("example.com")).toBe(false);
    expect(isForbiddenMonitorHost("EXAMPLE.COM.")).toBe(false);
    expect(isForbiddenMonitorHost("localhost")).toBe(true);
    expect(isForbiddenMonitorHost("a.b.local")).toBe(true);
    expect(isForbiddenMonitorHost("127.0.0.1")).toBe(true);
    expect(isForbiddenMonitorHost("[::1]")).toBe(true);
    expect(isForbiddenMonitorHost("metadata.goog")).toBe(true);
  });
});
