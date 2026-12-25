"use client";

import { Key } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ApiKeyFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** A key is saved for the provider and address now in the form. */
  saved: boolean;
  lastFour?: string | null;
  /** The saved key will be deleted on the next save. */
  removing: boolean;
  onRemovingChange: (removing: boolean) => void;
}

/** Input for a provider key. A saved key stays on the server and is only described here. */
export function ApiKeyField({ id, label, value, onChange, saved, lastFour, removing, onRemovingChange }: ApiKeyFieldProps) {
  const savedText = lastFour ? `Saved key ending in ${lastFour}` : "A key is saved";

  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="flex items-center gap-1.5">
        <Key className="h-3.5 w-3.5" />
        {label}
      </Label>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={saved && !removing ? savedText : "Enter your API key"}
        className="rounded-lg"
      />
      {saved && !value && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {removing
              ? "The saved key will be removed when you save."
              : "Leave empty to keep the saved key."}
          </span>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onRemovingChange(!removing)}>
            {removing ? "Keep key" : "Remove key"}
          </Button>
        </div>
      )}
    </div>
  );
}
