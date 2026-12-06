"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { api, setCsrf } from "@/lib/api";
import { Button, Card, ErrorNote, Field, inputClass } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api("/auth/login", { method: "POST", body: { email, password } });
      setCsrf(data.csrfToken);
      queryClient.setQueryData(["me"], data);
      router.replace("/");
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-12">
      <p className="font-display text-4xl text-brand">Miraboo</p>
      <p className="mb-8 mt-1 text-muted">Create and Dream. Sign in to the Studio.</p>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email"><input className={inputClass} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password"><input className={inputClass} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <ErrorNote error={error} />
          <Button type="submit" busy={busy} className="w-full">Sign in</Button>
        </form>
      </Card>
    </main>
  );
}
