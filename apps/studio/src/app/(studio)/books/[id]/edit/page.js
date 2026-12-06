 "use client";
import { use } from "react";
import Workspace from "@/components/editor/Workspace";

export default function EditPage({ params }) {
  const { id } = use(params);
  return <Workspace bookId={id} />;
}