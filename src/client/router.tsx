import { createBrowserRouter, type RouteObject } from "react-router";

import { AppShell } from "@/client/features/app/app-shell";
import { DashboardPage } from "@/client/features/app/dashboard-page";
import { RootLayout } from "@/client/features/app/root-layout";
import { ProtectedRoute } from "@/client/features/auth/protected-route";
import { DemoPage } from "@/client/features/demo/demo-page";
import { LandingPage } from "@/client/features/landing/landing-page";
import { NotFoundPage } from "@/client/features/not-found/not-found-page";

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      { path: "/", element: <LandingPage /> },
      { path: "/demo", element: <DemoPage /> },
      {
        path: "/app",
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppShell />,
            children: [{ index: true, element: <DashboardPage /> }],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
