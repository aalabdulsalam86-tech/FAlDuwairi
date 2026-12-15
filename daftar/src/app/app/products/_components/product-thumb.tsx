import Image from "next/image";
import { Package } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Product photo from a short-lived signed URL (private bucket). Served as-is: the optimizer cannot
 * fetch signed URLs and must not cache them.
 */
export function ProductThumb({
  url,
  alt,
  className,
  sizes = "160px",
}: {
  url: string | null;
  alt: string;
  className?: string;
  sizes?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-surface-2", className)}>
      {url ? (
        <Image src={url} alt={alt} fill unoptimized sizes={sizes} className="object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-muted/60" aria-hidden>
          <Package className="size-1/3 max-h-10 max-w-10" />
        </div>
      )}
    </div>
  );
}
