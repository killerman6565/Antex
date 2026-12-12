import { Link } from "wouter";
import { BrandLogo } from "@/components/brand-logo";
import { InstallApp } from "@/components/install-app";

export function AuthGateway() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border bg-white p-8 text-center shadow-sm">
        <BrandLogo className="mx-auto mb-7 h-14 w-auto" />
        <p className="mb-2 text-xs font-semibold  tracking-[0.22em] text-red-800">
          BMA MMS
        </p>
        <h1 className="mb-3 text-2xl font-semibold text-stone-900">Sign in to continue</h1>
        <p className="mb-8 text-sm leading-6 text-stone-600">
          Sign in or create an account to access inventory, receiving, issuing, and reports.
        </p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/sign-in"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-red-800 px-5 text-sm font-semibold text-white transition-colors hover:bg-red-900"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-red-800 px-5 text-sm font-semibold text-red-900 transition-colors hover:bg-red-50"
          >
            Create account
          </Link>
        </div>
        <div className="mt-4 flex justify-center">
          <InstallApp />
        </div>
      </section>
    </main>
  );
}
