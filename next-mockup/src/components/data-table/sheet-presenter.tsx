import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/**
 * Cómo se muestra el formulario. Hoy solo hay `SheetPresenter` (panel a la derecha); un modal o una
 * vista aparte serían otro `ResourcePresenter` con las mismas propiedades, sin tocar quien lo usa.
 */
export interface PresenterProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** El formulario ya montado (campos incluidos). */
  children: ReactNode;
  footer: ReactNode;
}
export type ResourcePresenter = (props: PresenterProps) => ReactNode;

export const SheetPresenter: ResourcePresenter = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-md">
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        {description ? <SheetDescription>{description}</SheetDescription> : null}
      </SheetHeader>
      <div className="flex-1 overflow-y-auto px-4 pb-4">{children}</div>
      <SheetFooter>{footer}</SheetFooter>
    </SheetContent>
  </Sheet>
);
