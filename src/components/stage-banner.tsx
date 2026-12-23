/** Only on the copy used for trying things out, so nobody mistakes it for the real one. */
export function StageBanner() {
  if (process.env.NEXT_PUBLIC_STAGE !== "staging") return null;
  return (
    <div
      dir="rtl"
      role="note"
      style={{ backgroundColor: "#ffc629", color: "#2a1140", paddingTop: "calc(var(--safe-top, 0px) + 6px)" }}
      className="no-print relative z-[60] px-4 pb-1.5 text-center text-sm font-bold"
    >
      نسخة تجربة · محلات وزباين مش حقيقيين
    </div>
  );
}
