import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ImageIcon } from "lucide-react";
import { AuthenticatedImage } from "@/components/authenticated-asset";

interface RollThumbProps {
  photoPath?: string | null;
  rollId?: string;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES = {
  sm: "w-8 h-8 rounded",
  md: "w-10 h-10 rounded-md",
  lg: "w-full h-48 rounded-lg",
};

export function RollThumb({ photoPath, rollId, size = "sm" }: RollThumbProps) {
  const [open, setOpen] = useState(false);
  const [imgError, setImgError] = useState(false);

  if (!photoPath || imgError) {
    return (
      <div className={`${SIZE_CLASSES[size]} bg-muted/60 border border-border/50 flex items-center justify-center shrink-0`}>
        <ImageIcon className="h-3.5 w-3.5 text-muted-foreground/40" />
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        className={`${SIZE_CLASSES[size]} overflow-hidden border border-border/50 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-primary/40 transition-shadow`}
        title={`View photo for ${rollId || "roll"}`}
      >
        <AuthenticatedImage
          path={photoPath}
          alt={rollId || "Roll photo"}
          className="w-full h-full object-cover"
          fallback={<ImageIcon className="h-3.5 w-3.5 text-muted-foreground/40" />}
          onError={() => setImgError(true)}
        />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl p-2">
          <AuthenticatedImage
            path={photoPath}
            alt={rollId || "Roll photo"}
            className="w-full rounded-lg object-contain max-h-[80vh]"
          />
          {rollId && (
            <p className="text-center text-sm font-mono text-muted-foreground pt-1 pb-2">{rollId}</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
