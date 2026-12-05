import { LinkButton } from "@/components/ui";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
      <Logo />
      <h1 className="text-3xl font-semibold">This page does not exist</h1>
      <p className="max-w-sm text-muted">The address may be wrong, or the item may not be shared with your account.</p>
      <LinkButton href="/">Go to the front page</LinkButton>
    </main>
  );
}
