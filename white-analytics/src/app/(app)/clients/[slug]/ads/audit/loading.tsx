import { Skeleton } from "@/components/ui/skeleton";

export default function AdsAuditLoading() {
  return (
    <>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-8 w-32 rounded-full" />
      </div>
      <div className="grid gap-(--gap) lg:grid-cols-3">
        <Skeleton className="h-56 rounded-[1.5rem]" />
        <Skeleton className="h-56 rounded-[1.5rem] lg:col-span-2" />
      </div>
      <Skeleton className="h-28 rounded-[1.5rem]" />
      <div className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-64 rounded-[1.5rem]" />
        <Skeleton className="h-48 rounded-[1.5rem]" />
      </div>
    </>
  );
}
