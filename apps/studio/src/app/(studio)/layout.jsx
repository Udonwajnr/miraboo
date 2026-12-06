"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, setCsrf } from "@/lib/api";
import { Button, Spinner } from "@/components/ui";

export default function StudioLayout({ children }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const data = await api("/auth/me");
      setCsrf(data.csrfToken);
      return data;
    },
    staleTime: Infinity,
  });

  useEffect(() => {
    if (me.error?.status === 401) router.replace("/login");
  }, [me.error, router]);

  async function signOut() {
    try { await api("/auth/logout", { method: "POST" }); } catch { /* the session is gone either way */ }
    queryClient.clear();
    router.replace("/login");
  }

  if (me.isPending || me.error?.status === 401) {
    return <div className="flex min-h-screen items-center justify-center text-brand"><Spinner className="h-8 w-8" /></div>;
  }
  if (me.error) {
    return <main className="mx-auto max-w-md px-5 py-20 text-center"><p className="font-display text-xl">The Studio could not reach the API.</p><p className="mt-2 text-sm text-muted">{me.error.message}</p><Button className="mt-5" onClick={() => me.refetch()}>Try again</Button></main>;
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-paper/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Link href="/" className="flex items-baseline gap-2">
            <span className="font-display text-2xl text-brand">Miraboo</span>
            <span className="text-sm text-muted">Studio</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-muted sm:inline">{me.data.user.email}</span>
            <Button variant="ghost" onClick={signOut} className="!py-1.5">Sign out</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
