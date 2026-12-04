import { toast } from "sonner";

// Toasts shared by the side panel (download started, mapping request sent).
// The old sidewalk-metrics detail content lived here; the county view is now src/damage/DamagePanel.tsx.

/** "Download started" toast body — matches the Figma toast design. */
function DownloadStartedToast({ subtitle }: { subtitle: string }) {
  return (
    <div className="flex w-[380px] items-center gap-[16px] rounded-[8px] border border-[#dfdfde] border-solid bg-[#fefefb] p-[15px] shadow-[0px_58px_35px_0px_rgba(0,0,0,0.05),0px_6px_14px_0px_rgba(0,0,0,0.1)]">
      <div className="flex size-[48px] shrink-0 items-center justify-center rounded-[4px] bg-[#f7f6f1]">
        <svg className="size-[24px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12.5 9.5 17 20 6.5" stroke="#282823" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex min-w-0 flex-col gap-[2px]">
        <p className="font-light text-[18px] leading-[1.2] text-[#282823]" style={{ fontVariationSettings: '"opsz" 14' }}>
          Download started
        </p>
        <p className="font-normal text-[12px] leading-[1.3] text-[#939391]" style={{ fontVariationSettings: '"opsz" 14' }}>
          {subtitle}
        </p>
      </div>
    </div>
  );
}

/** Show the download toast (bottom-right, auto-dismiss after 5s). */
export function showDownloadToast(subtitle: string) {
  toast.custom(() => <DownloadStartedToast subtitle={subtitle} />, { duration: 5000 });
}

/** "Request sent" toast body — same design as the download toast. */
function RequestSentToast({ county }: { county: string }) {
  return (
    <div className="flex w-[380px] items-center gap-[16px] rounded-[8px] border border-[#dfdfde] border-solid bg-[#fefefb] p-[15px] shadow-[0px_58px_35px_0px_rgba(0,0,0,0.05),0px_6px_14px_0px_rgba(0,0,0,0.1)]">
      <div className="flex size-[48px] shrink-0 items-center justify-center rounded-[4px] bg-[#f7f6f1]">
        <svg className="size-[24px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12.5 9.5 17 20 6.5" stroke="#282823" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex min-w-0 flex-col gap-[2px]">
        <p className="font-light text-[18px] leading-[1.2] text-[#282823]" style={{ fontVariationSettings: '"opsz" 14' }}>
          Request sent
        </p>
        <p className="font-normal text-[12px] leading-[1.3] text-[#939391]" style={{ fontVariationSettings: '"opsz" 14' }}>
          Mapping of {county} County, Florida
        </p>
      </div>
    </div>
  );
}

/** Show the "request sent" toast (bottom-right, auto-dismiss after 5s). */
export function showRequestSentToast(county: string) {
  toast.custom(() => <RequestSentToast county={county} />, { duration: 5000 });
}
