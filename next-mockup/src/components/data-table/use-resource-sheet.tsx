import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useForm, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { SheetPresenter, type ResourcePresenter } from "./sheet-presenter";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { ApiError } from "@/lib/api/errors";
import { apiErrorText, errorText } from "@/lib/api/error-messages";

export type ResourceMode = "create" | "edit";

/** Un fallo asignable a un campo del formulario. */
export interface FieldFailure<Values extends FieldValues> {
  field: Path<Values>;
  message: string;
}

export interface UseResourceSheetOptions<Row, Values extends FieldValues> {
  /** Nombre singular del recurso, ya traducido («usuario»): sale en el título. */
  name: string;
  /** El esquema de zod, o uno por modo (crear y editar suelen pedir campos distintos). */
  schema: z.ZodType<Values, Values> | ((mode: ResourceMode) => z.ZodType<Values, Values>);
  /** Valores iniciales: `null` al crear, la fila al editar. */
  defaultValues: (row: Row | null) => Values;
  /** Los campos del formulario (con los componentes `FormField` de shadcn). */
  fields: (
    form: UseFormReturn<Values>,
    context: { mode: ResourceMode; row: Row | null },
  ) => ReactNode;
  onSubmit: (values: Values, context: { mode: ResourceMode; row: Row | null }) => Promise<void>;
  /**
   * Traduce un error de la API a fallos de campo. Devuelve `null` para dejar el tratamiento por
   * defecto: cada `errors[{ field, code }]` de la API va a su campo si el formulario lo tiene.
   */
  describeError?: (error: unknown, mode: ResourceMode) => FieldFailure<Values>[] | null;
  presenter?: ResourcePresenter;
}

export interface ResourceSheetApi<Row> {
  openCreate: () => void;
  openEdit: (row: Row) => void;
  close: () => void;
  isOpen: boolean;
  mode: ResourceMode;
  /** Se pinta UNA vez en la página. */
  element: ReactNode;
}

/**
 * Un solo Sheet por página para crear y editar un recurso, con react-hook-form + zod. El formulario
 * se reinicia al abrir; los errores de la API se asignan a los campos y lo que no encaje sale arriba.
 */
export function useResourceSheet<Row, Values extends FieldValues>(
  options: UseResourceSheetOptions<Row, Values>,
): ResourceSheetApi<Row> {
  const { t } = useTranslation();
  const [state, setState] = useState<{ open: boolean; mode: ResourceMode; row: Row | null }>({
    open: false,
    mode: "create",
    row: null,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: (values, context, resolverOptions) => {
      const schema =
        typeof options.schema === "function" ? options.schema(state.mode) : options.schema;
      return zodResolver(schema)(values, context, resolverOptions);
    },
    defaultValues: options.defaultValues(null) as never,
  });
  const submitting = form.formState.isSubmitting;

  // Lo último que pasó quien llama (sus opciones cambian en cada render) sin que cambien las
  // funciones de abajo: `openEdit` va dentro de las acciones de fila y, si cambiase de identidad en
  // cada render, se recrearía todo lo que depende de ella.
  const latest = useRef({ options, form });
  useEffect(() => {
    latest.current = { options, form };
  });

  const open = useCallback((mode: ResourceMode, row: Row | null) => {
    const { options: current, form: currentForm } = latest.current;
    currentForm.reset(current.defaultValues(row) as never);
    setFormError(null);
    setState({ open: true, mode, row });
  }, []);
  const close = useCallback(() => setState((current) => ({ ...current, open: false })), []);
  const openCreate = useCallback(() => open("create", null), [open]);
  const openEdit = useCallback((row: Row) => open("edit", row), [open]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await options.onSubmit(values, { mode: state.mode, row: state.row });
      close();
    } catch (error) {
      const failures =
        options.describeError?.(error, state.mode) ?? defaultFailures<Values>(error, form);
      for (const failure of failures) {
        form.setError(failure.field, { type: "server", message: failure.message });
      }
      if (failures.length === 0) setFormError(errorText(error));
    }
  });

  const presenter = options.presenter ?? SheetPresenter;
  const element = presenter({
    open: state.open,
    onOpenChange: (next) => {
      if (!next && !submitting) close();
    },
    title:
      state.mode === "create"
        ? t("sheet.createTitle", { name: options.name })
        : t("sheet.editTitle", { name: options.name }),
    footer: (
      <>
        <Button type="submit" form={FORM_ID} disabled={submitting}>
          {submitting
            ? t("sheet.saving")
            : state.mode === "create"
              ? t("sheet.create")
              : t("sheet.save")}
        </Button>
        <Button type="button" variant="outline" disabled={submitting} onClick={close}>
          {t("sheet.cancel")}
        </Button>
      </>
    ),
    children: (
      <Form {...form}>
        <form
          id={FORM_ID}
          method="post"
          onSubmit={submit}
          className="flex flex-col gap-4"
          noValidate
        >
          {formError ? (
            <p role="alert" className="text-destructive text-sm">
              {formError}
            </p>
          ) : null}
          {options.fields(form, { mode: state.mode, row: state.row })}
        </form>
      </Form>
    ),
  });

  return {
    openCreate,
    openEdit,
    close,
    isOpen: state.open,
    mode: state.mode,
    element,
  };
}

const FORM_ID = "resource-sheet-form";

/** Por defecto, cada `{ field, code }` de la API va a su campo (si existe) con el código como texto. */
function defaultFailures<Values extends FieldValues>(
  error: unknown,
  form: UseFormReturn<Values>,
): FieldFailure<Values>[] {
  if (!(error instanceof ApiError)) return [];
  const known = Object.keys(form.getValues());
  return error.errors
    .filter((item) => known.includes(item.field))
    .map((item) => ({ field: item.field as Path<Values>, message: apiErrorText(item.code) }));
}
