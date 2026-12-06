"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, usd, when } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorNote, Spinner, STATUS_LABEL, STATUS_TONE } from "@/components/ui";

export default function BooksPage() {
  const books = useQuery({ queryKey: ["books"], queryFn: () => api("/books") });
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">Your books</h1>
          <p className="text-sm text-muted">Every book starts as a short idea and ends as a draft you review.</p>
        </div>
        <Link href="/books/new"><Button>New book</Button></Link>
      </div>
      <ErrorNote error={books.error} />
      {books.isPending && <div className="py-16 text-center text-brand"><Spinner className="mx-auto h-7 w-7" /></div>}
      {books.data?.length === 0 && <Empty title="No books yet">Describe an idea, set a budget, and Miraboo plans the pages for you to approve.</Empty>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {books.data?.map((b) => (
          <Link key={b.id} href={`/books/${b.id}`} className="group">
            <Card className="h-full transition-shadow group-hover:shadow-md">
              <div className="mb-3 flex items-start justify-between gap-3">
                <h2 className="font-display text-xl leading-tight">{b.title}</h2>
                <Badge tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status] ?? b.status}</Badge>
              </div>
              <p className="line-clamp-2 text-sm text-muted">{b.brief.prompt}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                <span>{b.brief.totalPages} pages</span>
                <span>Ages {b.brief.ageMin} to {b.brief.ageMax}</span>
                <span>{usd(b.budget.spentUsd)} of {usd(b.budget.limitUsd)}</span>
              </div>
              <p className="mt-2 text-xs text-muted">Updated {when(b.updatedAt)}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
