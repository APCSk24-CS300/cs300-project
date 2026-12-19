import { getTranslations } from "next-intl/server";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import LoginForm from "@/features/auth/components/LoginForm";
import { LogoutNotice } from "@/features/auth/components/LogoutNotice";

type LoginPageProps = {
  searchParams: Promise<{
    redirectTo?: string | string[];
    reason?: string | string[];
  }>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const t = await getTranslations("pages.login");
  const redirectTo = first(params.redirectTo);
  const reason = first(params.reason);

  return (
    <AuthLayout title={t("title")} subtitle={t("subtitle")}>
      <div className="mb-5 empty:hidden">
        <LogoutNotice reason={reason} />
      </div>
      <LoginForm redirectTo={redirectTo} />
    </AuthLayout>
  );
}

export default LoginPage;
