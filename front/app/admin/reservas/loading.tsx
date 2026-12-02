import { TableSkeleton } from "@/components/skeletons/view-skeletons";

export default function Loading() {
  return <TableSkeleton rows={5} cols={5} />;
}
