import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Upload, X, ImagePlus, Package } from "lucide-react";
import { GARMENT_TYPES } from "@/lib/constants";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { useGarmentTypes } from "@/lib/useGarmentTypes";
import { AuthenticatedImage } from "@/components/authenticated-asset";


interface EditRollDialogProps {
  roll: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (updatedRoll: any) => void;
}

async function uploadPhoto(file: File): Promise<string> {
  const res = await fetch("/api/storage/uploads/request-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
  });
  if (!res.ok) throw new Error("Failed to get upload URL");
  const { uploadURL, objectPath } = await res.json();
  const putRes = await fetch(uploadURL, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });
  if (!putRes.ok) throw new Error("Failed to upload photo");
  return objectPath;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

export function EditRollDialog({ roll, open, onOpenChange, onSaved }: EditRollDialogProps) {
  const { toast } = useToast();
  const { fabricTypes } = useFabricTypes();
  const { garmentTypes } = useGarmentTypes();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState(() => ({
    rollId:      roll.rollId     ?? "",
    type:        roll.type       ?? "",
    colour:      roll.colour     ?? "",
    colourCode:  roll.colourCode ?? "",
    cat:         roll.cat        ?? "",
    len:         roll.len        != null ? String(roll.len)    : "",
    remain:      roll.remain     != null ? String(roll.remain) : "",
    loc:         roll.loc        ?? "",
    storageLoc:  roll.storageLoc ?? "",
    supplier:    roll.supplier   ?? "",
    customer:    roll.customer   ?? "",
    po:          roll.po         ?? "",
    width:       roll.width      ?? "",
    gsm:         roll.gsm        ?? "",
    comp:        roll.comp       ?? "",
    shade:       roll.shade      ?? "",
    notes:       roll.notes      ?? "",
    garmentType: roll.garmentType ?? "",
  }));

  const [photoPath, setPhotoPath] = useState<string>(roll.photoPath ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  // The central list from Settings, falling back to the built-in list while it loads or if it is empty.
  // A value already on the roll stays selectable even if it is no longer on the list.
  const baseGarments: string[] = garmentTypes.length ? garmentTypes : [...GARMENT_TYPES];
  const garmentOptions: string[] = form.garmentType && !baseGarments.includes(form.garmentType) ? [form.garmentType, ...baseGarments] : baseGarments;

  function set(key: string, value: string) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  function handlePhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  }

  function removePhoto() {
    setPhotoFile(null);
    setPhotoPreview(null);
    setPhotoPath("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSave() {
    if (!form.rollId.trim()) {
      toast({ title: "Roll ID required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      let finalPhotoPath = photoPath;

      if (photoFile) {
        setUploading(true);
        try {
          finalPhotoPath = await uploadPhoto(photoFile);
        } finally {
          setUploading(false);
        }
      }

      const body: Record<string, any> = {
        rollId:     form.rollId.trim().toUpperCase(),
        type:       form.type,
        colour:     form.colour,
        colourCode: form.colourCode,
        cat:        form.cat,
        supplier:   form.supplier,
        customer:   form.customer,
        po:         form.po,
        width:      form.width,
        gsm:        form.gsm,
        comp:       form.comp,
        shade:       form.shade,
        notes:       form.notes,
        loc:         form.loc,
        storageLoc:  form.storageLoc,
        photoPath:   finalPhotoPath,
        garmentType: form.garmentType,
      };

      if (form.len !== "") body.len = parseFloat(form.len);
      if (form.remain !== "") body.remain = parseFloat(form.remain);

      const resp = await fetch(`/api/rolls/${roll.rollId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Save failed" }));
        throw new Error(err.error || "Save failed");
      }

      const updated = await resp.json();
      toast({ title: "Roll updated", description: `${updated.rollId} has been saved.` });
      onSaved(updated);
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: "Error saving roll", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const currentPhoto = photoPreview ?? (photoPath ? `/api/storage${photoPath}` : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            Edit Roll — <span className="font-mono text-primary">{roll.rollId}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Photo */}
          <div>
            <Label className="text-xs font-medium text-muted-foreground mb-2 block">Photo</Label>
            <div className="flex items-start gap-4">
              <div className="relative w-32 h-32 rounded-lg border-2 border-dashed border-muted-foreground/30 bg-muted/20 overflow-hidden flex items-center justify-center shrink-0">
                {currentPhoto ? (
                  <>
                    {photoPreview ? (
                      <img src={photoPreview} alt="Roll" className="w-full h-full object-cover" />
                    ) : (
                      <AuthenticatedImage path={photoPath} alt="Roll" className="w-full h-full object-cover" />
                    )}
                    <button
                      onClick={removePhoto}
                      className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5 hover:bg-black/80 transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <Package className="h-10 w-10 text-muted-foreground/30" />
                )}
              </div>
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handlePhotoSelect}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="h-4 w-4" />
                  {currentPhoto ? "Change Photo" : "Add Photo"}
                </Button>
                {photoFile && (
                  <p className="text-xs text-muted-foreground">{photoFile.name}</p>
                )}
                <p className="text-xs text-muted-foreground">JPEG, PNG or WebP. Max 10 MB.</p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Identity */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Roll ID">
              <Input
                className="font-mono "
                value={form.rollId}
                onChange={e => set("rollId", e.target.value.toUpperCase())}
                placeholder="e.g. FL-A1-WHT-001"
              />
            </Field>
            <Field label="Category">
              <Select value={form.cat} onValueChange={v => set("cat", v)}>
                <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="STOCK">STOCK</SelectItem>
                  <SelectItem value="CMT">CMT</SelectItem>
                  <SelectItem value="REMNANT">REMNANT</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>

          {/* Fabric Details */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Fabric Type">
              <Select value={form.type} onValueChange={v => set("type", v)}>
                <SelectTrigger><SelectValue placeholder="Select type…" /></SelectTrigger>
                <SelectContent>
                  {fabricTypes.map(t => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Dye lot">
              <Input
                value={form.colour}
                onChange={e => set("colour", e.target.value)}
                placeholder="e.g. LOT 059"
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <Field label="Colour Code">
              <Input
                className="font-mono"
                value={form.colourCode}
                onChange={e => set("colourCode", e.target.value)}
                placeholder="e.g. WHT-001"
              />
            </Field>
            <Field label="Shade">
              <Input
                value={form.shade}
                onChange={e => set("shade", e.target.value)}
                placeholder="e.g. Light"
              />
            </Field>
            <Field label="Garment Type">
              <Select
                value={form.garmentType || "__none__"}
                onValueChange={v => set("garmentType", v === "__none__" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select type…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— None —</SelectItem>
                  {garmentOptions.map(gt => (
                    <SelectItem key={gt} value={gt}>{gt}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Composition">
              <Input
                value={form.comp}
                onChange={e => set("comp", e.target.value)}
                placeholder="e.g. 100% Cotton"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Width">
              <Input
                value={form.width}
                onChange={e => set("width", e.target.value)}
                placeholder="e.g. 150cm"
              />
            </Field>
            <Field label="GSM">
              <Input
                type="number"
                value={form.gsm}
                onChange={e => set("gsm", e.target.value)}
                placeholder="e.g. 180"
              />
            </Field>
          </div>

          <Separator />

          {/* Quantities */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Original Length (m)">
              <Input
                type="number"
                min="0"
                step="0.1"
                className="font-mono"
                value={form.len}
                onChange={e => set("len", e.target.value)}
                placeholder="e.g. 100.0"
              />
            </Field>
            <Field label="Current Balance (m)">
              <Input
                type="number"
                min="0"
                step="0.1"
                className="font-mono"
                value={form.remain}
                onChange={e => set("remain", e.target.value)}
                placeholder="e.g. 84.5"
              />
            </Field>
          </div>

          <Separator />

          {/* Location */}
          <div className="grid grid-cols-1 gap-4">
            <Field label="Storage location (bin)">
              <Input
                value={form.storageLoc}
                onChange={e => set("storageLoc", e.target.value)}
                placeholder="e.g. bin name"
              />
            </Field>
          </div>

          <Separator />

          {/* Commercial */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Supplier">
              <Input
                value={form.supplier}
                onChange={e => set("supplier", e.target.value)}
                placeholder="Supplier name"
              />
            </Field>
            <Field label="Customer">
              <Input
                value={form.customer}
                onChange={e => set("customer", e.target.value)}
                placeholder="Customer (CMT)"
              />
            </Field>
          </div>

          <Field label="PO / Delivery Note">
            <Input
              className="font-mono"
              value={form.po}
              onChange={e => set("po", e.target.value)}
              placeholder="e.g. PO-1234"
            />
          </Field>

          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={e => set("notes", e.target.value)}
              placeholder="Any additional notes…"
              rows={3}
            />
          </Field>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || uploading} className="gap-2 min-w-[100px]">
            {saving || uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {uploading ? "Uploading…" : "Saving…"}
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                Save Changes
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
