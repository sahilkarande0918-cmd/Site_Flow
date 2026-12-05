import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountPicker } from "@/components/public/account-picker";
import { Residence } from "@/components/art";
import { Logo } from "@/components/logo";
import { DEMO_PEOPLE } from "@/server/demo/seed";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Log in" };
export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only paths inside this site: a link must not be able to send someone elsewhere after logging in.
  const target = next && /^\/[a-z]/.test(next) ? next : "/overview";
  return (
    <div className="mx-auto grid min-h-dvh max-w-[1440px] p-2 sm:p-4 lg:p-6">
      <div className="grid overflow-clip rounded-panel bg-workspace lg:grid-cols-[1fr_1.1fr]">
        <div className="relative hidden flex-col justify-between overflow-hidden bg-[#e4ded4] p-12 lg:flex">
          <Link href="/" aria-label="SiteFlow front page">
            <Logo />
          </Link>
          <Residence className="absolute right-0 bottom-28 w-[112%] max-w-none translate-x-[6%]" />
          <p className="max-w-[24ch] text-[28px] leading-tight font-semibold">From drawing to execution, without the delays.</p>
        </div>
        <main className="flex flex-col justify-center px-5 py-10 sm:px-12 lg:px-16">
          <Link href="/" className="mb-8 inline-flex items-center gap-2 self-start text-[13px] text-muted hover:text-ink">
            <ArrowLeft className="size-4" /> Front page
          </Link>
          {env.DEMO_MODE ? (
            <>
              <h1 className="text-[30px] leading-tight font-semibold sm:text-[36px]">Choose how to log in</h1>
              <p className="mt-3 max-w-[52ch] text-muted">
                This is a demonstration with five sample people on one project. No password is needed, and you can
                change to another person at any time.
              </p>
              <AccountPicker people={DEMO_PEOPLE.map(({ name, role }) => ({ name, role }))} target={target} />
              <p className="mt-8 max-w-[56ch] text-[13px] text-muted">
                You get your own private copy of the sample project. It is deleted after {env.DEMO_TTL_HOURS} hours
                without use. Do not upload real project documents here.
              </p>
            </>
          ) : (
            <>
              <h1 className="text-[30px] font-semibold">Sign-in is not set up yet</h1>
              <p className="mt-3 max-w-[52ch] text-muted">
                This installation is not in demonstration mode and no sign-in method has been connected. Nobody can
                enter until the administrator completes that step.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
