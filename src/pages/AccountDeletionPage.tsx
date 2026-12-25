import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';

export const AccountDeletionPage: React.FC = () => {
  useEffect(() => {
    document.title = 'Account & Data Deletion — Neydhal Clothing';
  }, []);

  return (
    <div className="flex-1 flex flex-col">
      <section className="bg-gradient-to-br from-[#431067] via-[#3A0C5A] to-[#2F094B] text-white border-b border-[#5D1B8C]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-gold-soft">
            Privacy &amp; Data Rights
          </p>
          <h1 className="font-display text-2xl sm:text-4xl font-semibold mt-2 leading-tight">
            Account &amp; Data Deletion
          </h1>
          <p className="mt-3 text-sm sm:text-base text-white/85 max-w-2xl leading-relaxed">
            You can request deletion of your Neydhal Clothing account and associated personal data at any time.
            Every verified request follows immediate deactivation, a 15-day restore window, and permanent deletion
            subject only to statutory tax and legal retention obligations.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-white/80">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20">
              <i className="fa-regular fa-calendar text-gold-soft" aria-hidden="true" />
              Last updated: December 23, 2026
            </span>
            <Link
              to="/policies?tab=privacy"
              className="inline-flex items-center gap-1.5 text-gold-soft hover:underline underline-offset-4"
            >
              <i className="fa-solid fa-user-shield" aria-hidden="true" />
              View Full Privacy Policy
            </Link>
          </div>
        </div>
      </section>

      <section className="max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Deletion Methods */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <article className="bg-white border border-stonewarm rounded-2xl p-6 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-gold-deep">
                <span className="w-6 h-6 rounded-full bg-[#431067] text-gold-soft inline-flex items-center justify-center text-xs">
                  1
                </span>
                Fastest — Directly in Your Account
              </div>
              <h2 className="font-display text-xl font-semibold text-stone-900">
                Delete Your Account Yourself (Self-Service)
              </h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Signed-in customers can deactivate and schedule their own account for deletion immediately in{' '}
                <strong>My Account</strong> — no email or phone call required.
              </p>
              <ol className="list-decimal pl-5 space-y-1.5 text-xs text-stone-700 leading-relaxed">
                <li>Sign in using Google Sign-In.</li>
                <li>
                  Open <strong>My Account → Delete Account</strong>.
                </li>
                <li>
                  Confirm by checking the acknowledgment box, typing <strong>DELETE</strong>, and clicking{' '}
                  <strong>Deactivate &amp; Delete</strong>.
                </li>
              </ol>
              <p className="text-xs text-stone-600 leading-relaxed">
                You will be signed out right away and can restore your account any time within{' '}
                <strong>15 days</strong> simply by signing back in with the same email or mobile number.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link
                to="/my-account#account-deletion"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors"
              >
                <i className="fa-solid fa-user-xmark" aria-hidden="true" />
                Delete in My Account
              </Link>
              <a
                href="https://security.google.com/settings/security/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/20 rounded-lg transition-colors"
              >
                <i className="fa-brands fa-google text-xs" aria-hidden="true" />
                Revoke Google Access
              </a>
            </div>
          </article>

          <article className="bg-white border border-stonewarm rounded-2xl p-6 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-gold-deep">
                <span className="w-6 h-6 rounded-full bg-[#431067] text-gold-soft inline-flex items-center justify-center text-xs">
                  2
                </span>
                Via Email or Phone / WhatsApp
              </div>
              <h2 className="font-display text-xl font-semibold text-stone-900">
                Request Without Reinstalling or Signing In
              </h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Send your deletion request directly from your <strong>registered email address</strong> or{' '}
                <strong>registered WhatsApp / mobile number</strong> so our team can verify ownership and deactivate your account.
              </p>
              <div className="bg-ivory border border-stonewarm rounded-xl p-4 space-y-2 text-xs text-stone-700">
                <p>
                  <strong className="text-stone-900">Email:</strong> support@neydhalclothing.in
                </p>
                <p>
                  <strong className="text-stone-900">Subject:</strong> Account Deletion Request
                </p>
                <p>
                  <strong className="text-stone-900">Phone / WhatsApp:</strong> +91 88073 92520
                </p>
                <p className="pt-1 border-t border-stonewarm/80 text-stone-600">
                  Please include your <strong>registered full name</strong>, your{' '}
                  <strong>registered email and/or mobile number</strong>, and your account code (if known, e.g., NC995).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a
                href="mailto:support@neydhalclothing.in?subject=Account%20Deletion%20Request&body=Hello%20Neydhal%20Clothing%20Support%2C%0A%0APlease%20delete%20my%20account%20and%20associated%20personal%20data.%0A%0ARegistered%20Name%3A%20%0ARegistered%20Email%20%2F%20Mobile%3A%20%0AAccount%20Code%20(if%20known)%3A%20"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                <i className="fa-solid fa-envelope text-gold-soft" aria-hidden="true" />
                Send Deletion Email
              </a>
              <a
                href="https://wa.me/918807392520?text=Account%20Deletion%20Request%20-%20Please%20help%20me%20delete%20my%20Neydhal%20Clothing%20account."
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/20 rounded-lg transition-colors"
              >
                <i className="fa-brands fa-whatsapp text-emerald-700" aria-hidden="true" />
                WhatsApp Support
              </a>
            </div>
          </article>
        </div>

        {/* 3-Stage Lifecycle */}
        <section className="bg-white border border-stonewarm rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
          <div className="border-b border-stonewarm pb-3.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-deep">Deletion Timeline</p>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
              What Happens After You Request Deletion?
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-ivory border border-stonewarm p-4 space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#431067]">
                <i className="fa-solid fa-power-off text-gold-deep" aria-hidden="true" />
                1. Immediate Deactivation
              </div>
              <p className="text-xs text-stone-700 leading-relaxed">
                Once your request is verified, your account is deactivated immediately, active sessions are signed out,
                and push notifications are unsubscribed.
              </p>
            </div>
            <div className="rounded-xl bg-ivory border border-stonewarm p-4 space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#431067]">
                <i className="fa-solid fa-clock-rotate-left text-gold-deep" aria-hidden="true" />
                2. 15-Day Restore Window
              </div>
              <p className="text-xs text-stone-700 leading-relaxed">
                For 15 calendar days after deactivation, you can change your mind and restore your account simply by
                signing back in with the same email or mobile number (or contacting support for manual requests).
              </p>
            </div>
            <div className="rounded-xl bg-ivory border border-stonewarm p-4 space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#431067]">
                <i className="fa-solid fa-trash-can text-gold-deep" aria-hidden="true" />
                3. Permanent Deletion
              </div>
              <p className="text-xs text-stone-700 leading-relaxed">
                After the 15-day window passes, your personal profile, login credentials, saved addresses, bag, and
                preferences are permanently deleted and cannot be recovered.
              </p>
            </div>
          </div>
        </section>

        {/* Data Deleted vs Retained */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-white border border-stonewarm rounded-2xl p-6 shadow-sm space-y-3">
            <h2 className="font-display text-lg font-semibold text-stone-900 flex items-center gap-2">
              <i className="fa-solid fa-circle-check text-emerald-700 text-base" aria-hidden="true" />
              Data Permanently Deleted
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-stone-700 leading-relaxed">
              <li>Customer profile (full name, email address, mobile/WhatsApp number, avatar)</li>
              <li>Login credentials, Google Sign-In link, and Recovery PIN hash</li>
              <li>Saved delivery addresses and checkout preferences</li>
              <li>Saved shopping bag, wishlist items, and notification subscriptions</li>
              <li>Active and historical session tokens</li>
            </ul>
          </section>

          <section className="bg-white border border-stonewarm rounded-2xl p-6 shadow-sm space-y-3">
            <h2 className="font-display text-lg font-semibold text-stone-900 flex items-center gap-2">
              <i className="fa-solid fa-scale-balanced text-[#431067] text-base" aria-hidden="true" />
              Limited Retention Exceptions
            </h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              Certain transactional records may be retained strictly as required by applicable law:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-stone-700 leading-relaxed">
              <li>Tax &amp; accounting records (orders, GST tax invoices, GST credit notes, payment/refund references)</li>
              <li>Active or disputed orders until fulfillment, delivery, or refund resolution is complete</li>
              <li>Security, fraud-prevention, and abuse-mitigation logs</li>
              <li>Records required to comply with applicable Indian statutory or legal mandates</li>
            </ul>
          </section>
        </div>

        <div className="bg-[#F3ECF8] border border-[#431067]/20 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs text-stone-700">
          <div>
            <p className="font-semibold text-[#431067]">Neydhal Clothing — Support &amp; Grievance Contact</p>
            <p className="mt-0.5">
              36/A/4 15TH WARD ST-1, VOC Nagar, Omalur, Salem, Tamil Nadu - 636455 &middot;{' '}
              support@neydhalclothing.in &middot; +91 88073 92520
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/policies?tab=privacy"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-[#431067] bg-white hover:bg-sand border border-[#431067]/20 rounded-lg transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
