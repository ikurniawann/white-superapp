import { Skeleton } from "@/components/ui/skeleton";

export default function ReportReviewLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-8 w-[480px] max-w-full rounded-full" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Skeleton className="h-[520px] rounded-[1.5rem]" />
        <Skeleton className="h-[520px] rounded-[1.5rem]" />
      </div>
    </div>
  );
}
