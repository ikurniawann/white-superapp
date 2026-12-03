"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TEMPLATE_NAME_MAX } from "@/features/campaigns/templates";
import { c } from "@/features/campaigns/strings";

/** Name prompt for "Simpan sebagai template". */
export function TemplateDialog({
  open,
  onOpenChange,
  defaultName,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultName: string;
  onSave: (name: string) => Promise<boolean>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <TemplateForm defaultName={defaultName} onSave={onSave} onClose={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TemplateForm({
  defaultName,
  onSave,
  onClose,
}: {
  defaultName: string;
  onSave: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = React.useState(defaultName);
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    start(async () => {
      if (await onSave(name.trim())) onClose();
    });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{c.saveAsTemplate}</DialogTitle>
        <DialogDescription>{c.templateDialogDesc}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="tpl-name">{c.templateNameLabel}</Label>
        <Input
          id="tpl-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={TEMPLATE_NAME_MAX}
          autoFocus
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {c.cancel}
        </Button>
        <Button type="submit" disabled={pending || !name.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {c.saveAsTemplate}
        </Button>
      </DialogFooter>
    </form>
  );
}
