// Owned, shadcn-style wrappers over Radix primitives, styled with the shared tokens.
import * as AccordionP from '@radix-ui/react-accordion';
import * as DialogP from '@radix-ui/react-dialog';
import * as DropdownP from '@radix-ui/react-dropdown-menu';
import * as ScrollP from '@radix-ui/react-scroll-area';
import * as SelectP from '@radix-ui/react-select';
import * as TabsP from '@radix-ui/react-tabs';
import * as TooltipP from '@radix-ui/react-tooltip';
import Check from 'lucide-react/icons/check';
import ChevronDown from 'lucide-react/icons/chevron-down';
import { motion } from 'motion/react';
import { useId, type ReactNode } from 'react';

export const EASE = [0.22, 1, 0.36, 1] as const;
export const TRANSITION = { duration: 0.22, ease: EASE };

export function Select({
  value,
  defaultValue,
  onChange,
  options,
  label,
  name,
  className = ''
}: {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: [value: string, label: string][];
  label: string;
  name?: string;
  className?: string;
}) {
  return (
    <SelectP.Root value={value} defaultValue={defaultValue} onValueChange={onChange} name={name}>
      <SelectP.Trigger aria-label={label} className={`field mt-0 inline-flex min-w-0 cursor-pointer items-center justify-between gap-2 ${className}`}>
        <span className="truncate">
          <SelectP.Value />
        </span>
        <ChevronDown size={16} aria-hidden className="flex-none" />
      </SelectP.Trigger>
      <SelectP.Portal>
        <SelectP.Content position="popper" sideOffset={4} className="menu max-h-80 min-w-[var(--radix-select-trigger-width)]">
          <SelectP.Viewport>
            {options.map(([v, text]) => (
              <SelectP.Item key={v} value={v} className="menu-item">
                <SelectP.ItemText>{text}</SelectP.ItemText>
                <SelectP.ItemIndicator>
                  <Check size={16} aria-hidden />
                </SelectP.ItemIndicator>
              </SelectP.Item>
            ))}
          </SelectP.Viewport>
        </SelectP.Content>
      </SelectP.Portal>
    </SelectP.Root>
  );
}

/** A modal. With `locked` it cannot be dismissed by Escape or an outside click. */
export function Modal({
  open,
  onClose,
  title,
  children,
  locked,
  className = 'w-[640px]'
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  locked?: boolean;
  className?: string;
}) {
  return (
    <DialogP.Root open={open} onOpenChange={(next) => !next && !locked && onClose()}>
      <DialogP.Portal>
        <DialogP.Overlay className="overlay" />
        <DialogP.Content
          aria-describedby={undefined}
          className="modal-frame"
          onEscapeKeyDown={(e) => locked && e.preventDefault()}
          onPointerDownOutside={(e) => locked && e.preventDefault()}
        >
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={TRANSITION} className={`modal-card ${className}`}>
            <DialogP.Title className="sr-only">{title}</DialogP.Title>
            {children}
          </motion.div>
        </DialogP.Content>
      </DialogP.Portal>
    </DialogP.Root>
  );
}

export function Tabs<T extends string>({ value, onChange, options, children }: { value: T; onChange: (v: T) => void; options: [T, string][]; children?: ReactNode }) {
  const id = useId();
  return (
    <TabsP.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <TabsP.List className="seg mb-6">
        {options.map(([v, text]) => (
          <TabsP.Trigger key={v} value={v} className="relative">
            {v === value && <motion.span layoutId={id} transition={TRANSITION} className="bg-brand-tint absolute inset-0 rounded-[8px]" />}
            <span className={`relative ${v === value ? 'text-brand-ink font-medium' : ''}`}>{text}</span>
          </TabsP.Trigger>
        ))}
      </TabsP.List>
      <TabsP.Content value={value}>{children}</TabsP.Content>
    </TabsP.Root>
  );
}

export const Tip = ({ label, children }: { label: string; children: ReactNode }) => (
  <TooltipP.Root>
    <TooltipP.Trigger asChild>{children}</TooltipP.Trigger>
    <TooltipP.Portal>
      <TooltipP.Content sideOffset={8} className="tooltip">
        {label}
      </TooltipP.Content>
    </TooltipP.Portal>
  </TooltipP.Root>
);
export const TipProvider = TooltipP.Provider;

export const Collapsible = ({ title, icon, children, open }: { title: string; icon?: ReactNode; children: ReactNode; open?: boolean }) => (
  <AccordionP.Root type="single" collapsible defaultValue={open ? 'item' : undefined}>
    <AccordionP.Item value="item">
      <AccordionP.Header>
        <AccordionP.Trigger className="group flex w-full cursor-pointer items-center gap-3 text-left font-medium">
          {icon}
          <span className="flex-1">{title}</span>
          <ChevronDown size={16} aria-hidden className="group-data-[state=open]:rotate-180" />
        </AccordionP.Trigger>
      </AccordionP.Header>
      <AccordionP.Content className="pt-2">{children}</AccordionP.Content>
    </AccordionP.Item>
  </AccordionP.Root>
);

export const Scroll = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <ScrollP.Root className={`overflow-hidden ${className}`} type="auto">
    {/* Radix wraps content in a table-display div, which would let long rows stretch the pane. */}
    <ScrollP.Viewport className="h-full w-full [&>div]:!block">{children}</ScrollP.Viewport>
    <ScrollP.Scrollbar orientation="vertical" className="flex w-2 touch-none">
      <ScrollP.Thumb className="bg-muted/50 flex-1 rounded-[2px]" />
    </ScrollP.Scrollbar>
  </ScrollP.Root>
);

export function Menu({ trigger, items }: { trigger: ReactNode; items: { label: string; icon?: ReactNode; onSelect: () => void }[] }) {
  return (
    <DropdownP.Root>
      <DropdownP.Trigger asChild>{trigger}</DropdownP.Trigger>
      <DropdownP.Portal>
        <DropdownP.Content side="top" align="start" sideOffset={8} className="menu min-w-56">
          {items.map((item) => (
            <DropdownP.Item key={item.label} className="menu-item justify-start gap-3" onSelect={item.onSelect}>
              {item.icon}
              {item.label}
            </DropdownP.Item>
          ))}
        </DropdownP.Content>
      </DropdownP.Portal>
    </DropdownP.Root>
  );
}
