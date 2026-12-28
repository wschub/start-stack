import { useState } from "react";
import { useTranslation } from "react-i18next";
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

export interface CreatedUser {
  email: string;
  /** Solo si la API lo dio (quien da el alta es superadministrador). Quien lo tenga puede fijar la contraseña. */
  passwordResetLink?: string;
}

interface CreatedUserDialogProps {
  created: CreatedUser;
  onClose: () => void;
}

/**
 * Cómo entrará la persona recién creada cuando el administrador no le pone contraseña. El enlace se enseña una
 * vez: vive en el estado de la página, y se descarta al cerrar.
 */
export function CreatedUserDialog({ created, onClose }: CreatedUserDialogProps) {
  const { t } = useTranslation();
  const [copy, setCopy] = useState<"copied" | "failed" | null>(null);
  const { email, passwordResetLink: link } = created;

  async function copyLink(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopy("copied");
    } catch {
      // Sin permiso o sin HTTPS: el enlace sigue a la vista y seleccionable.
      setCopy("failed");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Un clic fuera no lo cierra: el enlace no se puede recuperar. */}
      <DialogContent showCloseButton={false} onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("users.created.title")}</DialogTitle>
          <DialogDescription>
            {link
              ? t("users.created.withLink", { email })
              : t("users.created.withoutLink", { email, forgot: t("account.login.forgot") })}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="password-reset-link">{t("users.created.link")}</Label>
            <Input
              id="password-reset-link"
              readOnly
              value={link}
              onFocus={(event) => event.target.select()}
            />
            {copy === "copied" ? (
              <p role="status" className="text-sm">
                {t("users.created.copied")}
              </p>
            ) : null}
            {copy === "failed" ? (
              <p role="alert" className="text-destructive text-sm">
                {t("users.created.copyFailed")}
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          {link ? (
            <Button variant="outline" onClick={() => void copyLink(link)}>
              {t("users.created.copy")}
            </Button>
          ) : null}
          <Button onClick={onClose}>{t("users.created.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
