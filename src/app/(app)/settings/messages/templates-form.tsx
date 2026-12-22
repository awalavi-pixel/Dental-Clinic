"use client";
import { useRef, useState } from "react";
import { useActionForm } from "@/components/form";
import { Label, Textarea } from "@/components/ui/input";
import { MESSAGE_TEMPLATE_KEYS, MESSAGE_TEMPLATES, type MessageTemplate } from "@/lib/settings";
import { fillTemplate } from "@/lib/utils";
import { updateTemplatesAction } from "@/server/actions/settings";
import { SettingsForm } from "../settings-form";

export function TemplatesForm({ defaults, example }: { defaults: Record<MessageTemplate, string>; example: Record<string, string> }) {
  const form = useActionForm(updateTemplatesAction);
  return (
    <SettingsForm form={form}>
      <h2 className="text-sm font-semibold">Message texts</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">Staff can still change a message before they send it. Click a detail to put it into the text.</p>
      <div className="mt-6 space-y-8">
        {MESSAGE_TEMPLATE_KEYS.map((key) => (
          <TemplateField key={key} template={key} defaultValue={defaults[key]} example={example} error={form.error(key)} />
        ))}
      </div>
    </SettingsForm>
  );
}

function TemplateField({ template, defaultValue, example, error }: { template: MessageTemplate; defaultValue: string; example: Record<string, string>; error?: string }) {
  const { label, use, placeholders } = MESSAGE_TEMPLATES[template];
  const [text, setText] = useState(defaultValue);
  const field = useRef<HTMLTextAreaElement>(null);

  function insert(name: string) {
    const el = field.current!;
    el.focus();
    el.setRangeText(`{${name}}`, el.selectionStart, el.selectionEnd, "end");
    setText(el.value);
  }

  return (
    <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
      <div className="min-w-0">
        <Label htmlFor={template}>{label}</Label>
        <p className="mb-2 mt-0.5 text-xs text-muted-foreground">{use}</p>
        <Textarea ref={field} id={template} name={template} rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error || undefined} />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.entries(placeholders).map(([name, description]) => (
            <button
              key={name}
              type="button"
              title={description}
              onClick={() => insert(name)}
              className="rounded-md border border-border bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-brand hover:text-foreground"
            >
              {`{${name}}`}
            </button>
          ))}
        </div>
        {error && (
          <p className="mt-2 text-xs text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="min-w-0">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Example</p>
        <div className="whitespace-pre-wrap break-words rounded-xl rounded-tl-sm border border-border bg-subtle px-4 py-3 text-[13px] leading-relaxed">{fillTemplate(text, example)}</div>
      </div>
    </div>
  );
}
