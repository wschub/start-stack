import { Navigate, useLocation, useNavigate } from "react-router";
import { useSession } from "@/app/hooks";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { APP_NAME } from "@/config";
import { LoginForm } from "../components/login-form";

interface LocationState {
  from?: { pathname: string; search?: string };
}

export function LoginPage() {
  const status = useSession((state) => state.status);
  const navigate = useNavigate();
  const from = (useLocation().state as LocationState | null)?.from;
  const destination = from ? `${from.pathname}${from.search ?? ""}` : "/";

  if (status === "authenticated") return <Navigate to={destination} replace />;

  return (
    <div className="relative flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="absolute top-4 right-4 flex gap-1">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="text-center text-lg font-semibold">{APP_NAME}</p>
        <LoginForm onSuccess={() => void navigate(destination, { replace: true })} />
      </div>
    </div>
  );
}
