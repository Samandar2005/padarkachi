import { Footer } from "@/components/shop/footer";
import { Header } from "@/components/shop/header";
import { Toaster } from "@/components/shop/toaster";
import "@/styles/shop.css";

export default function ShopLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Header />
      <main id="asosiy" tabIndex={-1}>
        {children}
      </main>
      <Footer />
      <Toaster />
    </>
  );
}
