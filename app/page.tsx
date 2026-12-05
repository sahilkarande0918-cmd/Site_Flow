import { ArrowRight, Check } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { ContactForm } from "@/components/public/contact-form";
import { PublicNav } from "@/components/public/nav";
import { Residence } from "@/components/art";
import { Logo } from "@/components/logo";
import { Badge, buttonClass } from "@/components/ui";
import { currentActor } from "@/server/auth/session";
import { ROLE_LABEL, type Role } from "@/lib/domain";
import review from "@/public/product/review.png";
import phone from "@/public/product/contractor.png";

const STEPS = [
  ["Prepare", "The Project Manager assigns a drawing with a deadline. The person responsible confirms receipt."],
  ["Review", "The Architect opens the drawing in the browser and marks comments exactly where they apply."],
  ["Correct", "Comments go back as one clear list. The next revision is compared with the last one."],
  ["Approve and lock", "The approved revision is sealed. It can be superseded, never edited or replaced."],
  ["Issue", "The contractor gets a stamped copy with a QR code and confirms receipt on a phone."],
  ["Build", "Progress, photographs and site queries stay attached to the exact drawing used."],
];
const ROLES: [Role, string][] = [
  ["pm", "Sees what is stuck, with whom and why. Sends one follow-up instead of ten calls."],
  ["architect", "Has one queue of drawings to review, longest waiting first."],
  ["structural", "Gets the architectural reference and the comments in one place."],
  ["mep", "Knows which drawing is holding up the electrical, plumbing or duct layout."],
  ["contractor", "Opens only the current, stamped drawing. Raises a query with a photograph."],
];

export default async function FrontPage() {
  const actor = await currentActor();
  const enter = actor ? { href: "/overview", label: "Open my workspace" } : { href: "/login", label: "Log in" };
  return (
    <div className="mx-auto max-w-[1440px] p-2 sm:p-4 lg:p-6">
      <div className="overflow-clip rounded-panel bg-workspace">
        <PublicNav enter={enter} />

        <main>
          <section className="grid items-end gap-x-6 gap-y-10 px-5 pt-10 sm:px-10 lg:grid-cols-[1.05fr_1fr] lg:px-14 lg:pt-16">
            <div className="stagger lg:pb-16">
              <h1 className="max-w-[13ch] text-[42px] leading-[1.04] font-semibold tracking-[-0.035em] sm:text-[60px]">
                Know who has every drawing.
              </h1>
              <p className="mt-6 max-w-[46ch] text-[17px] leading-relaxed text-muted">
                SiteFlow follows each construction drawing from first draft to site. It shows where work is waiting,
                reminds the right person, and makes sure only the approved revision is built.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href={enter.href} className={buttonClass({ size: "lg" })}>
                  {enter.label} <ArrowRight />
                </Link>
                <a href="#how" className={buttonClass({ size: "lg", variant: "secondary" })}>
                  See how it works
                </a>
              </div>
            </div>
            <Residence className="w-full animate-fade" />
          </section>

          <section className="px-3 sm:px-10 lg:px-14" aria-labelledby="film">
            <div className="overflow-hidden rounded-[22px] bg-canvas p-2 sm:rounded-panel sm:p-4">
              <video
                controls
                playsInline
                preload="metadata"
                poster="/video/siteflow-explainer.jpg"
                className="aspect-video w-full rounded-[16px] bg-canvas sm:rounded-[20px]"
                aria-describedby="film"
              >
                <source src="/video/siteflow-explainer.mp4" type="video/mp4" />
                <track kind="captions" src="/video/siteflow-explainer.hi.vtt" srcLang="hi" label="Hinglish" />
              </video>
            </div>
            <p id="film" className="mt-3 px-2 text-[14px] text-muted">
              SiteFlow in two minutes, in Hinglish: one drawing from the Project Manager to the site, as each of the five
              people sees it. Subtitles are under the captions button.
            </p>
          </section>

          <section id="what" className="px-5 py-20 sm:px-10 lg:px-14 lg:py-28">
            <h2 className="max-w-[20ch] text-[32px] leading-[1.12] font-semibold sm:text-[42px]">
              A drawing can sit with one person for days. Nobody notices until site asks.
            </h2>
            <div className="mt-12 grid gap-3 lg:grid-cols-12">
              <article className="flex flex-col justify-between gap-10 rounded-card bg-ink p-7 text-white lg:col-span-5 lg:row-span-2">
                <div>
                  <h3 className="text-xl font-semibold">Four questions, always answered</h3>
                  <p className="mt-2 text-white/65">Open any drawing and the answer is on the first line.</p>
                </div>
                <dl className="divide-y divide-white/12 text-[15px]">
                  {[
                    ["Who has it?", "Vikram Patil, Structural"],
                    ["Since when?", "9 days"],
                    ["What is it holding up?", "5 other drawings"],
                    ["What happens next?", "Submit for review"],
                  ].map(([q, a]) => (
                    <div key={q} className="flex flex-wrap justify-between gap-x-6 py-3.5">
                      <dt className="text-white/65">{q}</dt>
                      <dd className="font-medium text-sand">{a}</dd>
                    </div>
                  ))}
                </dl>
              </article>
              <article className="rounded-card bg-card p-7 lg:col-span-7">
                <h3 className="text-xl font-semibold">Follow-ups that send themselves</h3>
                <p className="mt-2 max-w-[60ch] text-muted">
                  No acknowledgement after a day, a deadline in two days, a review that has waited too long: the person
                  is reminded, then the Project Manager is told. Nobody is reminded twice for the same thing.
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Badge>After 24 hours: reminder</Badge>
                  <Badge tone="pending">2 days before: deadline</Badge>
                  <Badge tone="overdue">Overdue: escalation</Badge>
                </div>
              </article>
              <article className="rounded-card bg-card p-7 lg:col-span-4">
                <h3 className="text-xl font-semibold">Keep your Excel register</h3>
                <p className="mt-2 text-muted">
                  Upload it as it is. Columns are recognised, every row is checked, and your own drawing numbers stay
                  unchanged.
                </p>
              </article>
              <article className="rounded-card bg-sand-soft p-7 lg:col-span-3">
                <h3 className="text-xl font-semibold">Reports in seconds</h3>
                <p className="mt-2 text-[#5d5243]">
                  Twelve reports in PDF and Excel, including the weekly meeting agenda.
                </p>
              </article>
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-[1.55fr_1fr]">
              <article className="overflow-hidden rounded-card bg-card">
                <div className="p-7 pb-6">
                  <h3 className="text-xl font-semibold">Review in the browser, on the drawing itself</h3>
                  <p className="mt-2 max-w-[60ch] text-muted">
                    Pin a comment or draw a box. Compare two revisions side by side. No plugin, no marked-up scans in a
                    chat group.
                  </p>
                </div>
                <Image src={review} alt="Drawing review screen with comments pinned on the sheet" sizes="(max-width: 1024px) 100vw, 800px" className="w-full border-t border-line" />
              </article>
              <article className="flex flex-col overflow-hidden rounded-card bg-[#dfd8cd]">
                <div className="p-7 pb-6">
                  <h3 className="text-xl font-semibold">Made for the site, not only the office</h3>
                  <p className="mt-2 text-[#5c574e]">
                    Acknowledge a drawing, open the stamped copy, photograph a problem. It works in any phone browser.
                  </p>
                </div>
                <div className="mt-auto flex justify-center px-10">
                  <Image src={phone} alt="Contractor screen on a phone" sizes="300px" className="w-full max-w-[270px] rounded-t-[26px] border-x-[7px] border-t-[7px] border-ink" />
                </div>
              </article>
            </div>
          </section>

          <section id="how" className="bg-card px-5 py-20 sm:px-10 lg:px-14 lg:py-28">
            <h2 className="text-[32px] leading-[1.12] font-semibold sm:text-[42px]">From drawing to execution</h2>
            <p className="mt-3 max-w-[56ch] text-[16px] text-muted">
              The same path your team already follows. SiteFlow keeps it moving and remembers every step.
            </p>
            <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {STEPS.map(([t, d], i) => (
                <li key={t} className="border-t-[3px] border-ink pt-5" style={i === 3 ? { borderColor: "var(--color-sand)" } : undefined}>
                  <h3 className="text-lg font-semibold">
                    <span className="tabular mr-2 text-muted">{i + 1}</span>
                    {t}
                  </h3>
                  <p className="mt-2 text-muted">{d}</p>
                </li>
              ))}
            </ol>
            <p className="mt-12 max-w-[70ch] rounded-2xl bg-sand-soft px-6 py-5 text-[15px]">
              Problem on site after approval? The contractor raises a query, the Project Manager or Architect unlocks a
              new revision, and the old one stays on record exactly as it was approved.
            </p>
          </section>

          <section id="about" className="grid gap-x-16 gap-y-12 px-5 py-20 sm:px-10 lg:grid-cols-[1fr_1.15fr] lg:px-14 lg:py-28">
            <div>
              <h2 className="text-[32px] leading-[1.12] font-semibold sm:text-[42px]">About SiteFlow</h2>
              <div className="mt-6 max-w-[52ch] space-y-4 text-[16px] leading-relaxed text-muted">
                <p>
                  Most construction teams coordinate drawings through WhatsApp, email, Excel registers and phone calls.
                  The people are capable. What gets lost is the handover between them.
                </p>
                <p>
                  SiteFlow is built for that gap. It is not an accounting system or a modelling tool. It does one job:
                  reduce the time a drawing spends waiting between people.
                </p>
                <p>
                  Approval always stays with the responsible engineer. The assistant can find, count and summarise. It
                  cannot approve a drawing or change a deadline.
                </p>
              </div>
              <ul className="mt-8 space-y-2.5">
                {["Every action is recorded with name, time and reason", "Each person sees only what their role needs", "Runs on your own server or cloud account"].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="mt-0.5 size-[18px] shrink-0" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-lg font-semibold">One project, five views of it</h3>
              <ul className="divide-y divide-line border-t border-line">
                {ROLES.map(([r, t]) => (
                  <li key={r} className="grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[180px_1fr]">
                    <span className="font-semibold">{ROLE_LABEL[r]}</span>
                    <span className="text-muted">{t}</span>
                  </li>
                ))}
              </ul>
              <Link href={enter.href} className={buttonClass({ size: "lg" }, "mt-8")}>
                {actor ? "Open my workspace" : "Try all five accounts"} <ArrowRight />
              </Link>
            </div>
          </section>

          <section id="contact" className="px-3 pb-3 sm:px-6 sm:pb-6">
            <div className="grid gap-10 rounded-panel bg-canvas p-6 sm:p-10 lg:grid-cols-2 lg:p-14">
              <div>
                <h2 className="text-[32px] leading-[1.12] font-semibold sm:text-[42px]">Show us your register</h2>
                <p className="mt-4 max-w-[44ch] text-[16px] text-muted">
                  Tell us how many drawings you handle and where they get stuck. We will show you the same project in
                  SiteFlow.
                </p>
              </div>
              <ContactForm />
            </div>
          </section>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 pt-6 pb-8 text-[13px] text-muted sm:px-10 lg:px-14">
          <Logo />
          <p>From drawing to execution, without the delays.</p>
          <nav className="flex gap-5" aria-label="Footer">
            <a href="#what" className="hover:text-ink">What it does</a>
            <a href="#about" className="hover:text-ink">About</a>
            <a href="#contact" className="hover:text-ink">Contact</a>
            <Link href={enter.href} className="hover:text-ink">{enter.label}</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
