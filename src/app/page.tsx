"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { MainLayout } from "@/components/MainLayout";
import { Thread } from "@/components/Thread";

/**
 * The new-chat screen. The thread id is generated here but NO thread row is created until the
 * first message: the stream route's ensureThread() creates it, titled from that message.
 * Creating a row on page load filled the sidebar with empty "New thread" entries, one per visit.
 */
export default function Home() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [draftThreadId] = useState(() => crypto.randomUUID());

  return (
    <MainLayout>
      <Thread
        threadId={draftThreadId}
        onFirstMessageSent={(id) => {
          queryClient.invalidateQueries({ queryKey: ["threads"] });
          router.replace(`/thread/${id}`);
        }}
      />
    </MainLayout>
  );
}
