import { useTranslation } from "react-i18next";

export function MissingSettings({ names }: { names: string[] }) {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <div role="alert" className="bg-muted max-w-md rounded-md border p-4 text-sm">
        <p className="font-medium">{t("setup.title")}</p>
        <p className="text-muted-foreground mt-1">{t("setup.description")}</p>
        <ul className="mt-2 font-mono">
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </div>
    </main>
  );
}
