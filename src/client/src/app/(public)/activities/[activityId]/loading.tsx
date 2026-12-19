import { ActivityDetailSkeleton } from "@/components/ui/skeletons/PageSkeletons";

export default function Loading() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
      <ActivityDetailSkeleton />
    </main>
  );
}
