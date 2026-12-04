import { Toaster } from "sonner";
import Frame3 from "@/imports/Frame2147232729/index";

export default function App() {
  return (
    <div className="w-screen h-screen overflow-hidden">
      <Frame3 />
      {/* Toasts (e.g. "Download started") appear bottom-right; unstyled so our custom card controls the look. */}
      <Toaster position="bottom-right" toastOptions={{ unstyled: true }} offset={24} />
    </div>
  );
}
