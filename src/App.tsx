import { Suspense, lazy } from "react";
import { CartDrawer } from "./components/CartDrawer";
import { CheckoutPanel } from "./components/CheckoutPanel";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Toasts } from "./components/Toasts";
import { useShop } from "./lib/context";
import { AboutPage } from "./pages/About";
import { LoginPage, SignupPage } from "./pages/Auth";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordReset";
import VerifyEmailPage from "./pages/Verify";
import { CatalogPage } from "./pages/Catalog";
import { ContactPage } from "./pages/Contact";
import { FaqPage } from "./pages/Faq";
import { HomePage } from "./pages/Home";
import { LegalPage } from "./pages/Legal";
import { NotFoundPage } from "./pages/NotFound";
import { OrdersPage } from "./pages/Orders";
import { ProductPage } from "./pages/Product";

// The staff back office is only for the shop team: it ships as its own chunk, so
// shoppers never download it (and it is not linked anywhere in the shopper chrome).
const StaffPage = lazy(() => import("./pages/Staff"));

/**
 * Thin application shell: shared chrome around whichever view the shop
 * router (in `ShopProvider`) has selected. All state lives in the context.
 */
export default function App() {
  const { view, productId } = useShop();

  // Keying the view remounts it on navigation, which replays the page
  // entrance animation and resets per-product local state (quantity, etc.).
  const viewKey = view === "product" ? `product-${productId ?? "none"}` : view;

  return (
    <div className="site">
      <Header />
      <main id="main" tabIndex={-1}>
        <div className="page-view" key={viewKey}>
          {view === "home" && <HomePage />}
          {view === "catalog" && <CatalogPage />}
          {view === "product" && <ProductPage />}
          {view === "orders" && <OrdersPage />}
          {view === "login" && <LoginPage />}
          {view === "signup" && <SignupPage />}
          {view === "forgot" && <ForgotPasswordPage />}
          {view === "reset" && <ResetPasswordPage />}
          {view === "verify" && <VerifyEmailPage />}
          {view === "staff" && (
            <Suspense fallback={null}>
              <StaffPage />
            </Suspense>
          )}
          {view === "faq" && <FaqPage />}
          {view === "contact" && <ContactPage />}
          {view === "about" && <AboutPage />}
          {(view === "legal" ||
            view === "terms" ||
            view === "privacy" ||
            view === "returns") && <LegalPage doc={view} />}
          {view === "notFound" && <NotFoundPage />}
        </div>
      </main>
      <Footer />
      <CartDrawer />
      <CheckoutPanel />
      <Toasts />
    </div>
  );
}
