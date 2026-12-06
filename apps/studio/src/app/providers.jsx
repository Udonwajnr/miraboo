"use client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

export default function Providers({ children }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: (count, err) => err?.status !== 401 && err?.status !== 404 && count < 2 } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
