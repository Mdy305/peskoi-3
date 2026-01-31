import React from "react";
import { Link, useLocation } from "react-router-dom";
import { createPageUrl } from "@/utils";
import PlatformProvider from "@/components/providers/PlatformProvider";

const navigationSections = [
  {
    title: "Core Ops",
    items: [
      { title: "Call Center", url: createPageUrl("CallCenter") },
      { title: "Inbox", url: createPageUrl("Inbox") },
      { title: "Appointments", url: createPageUrl("Appointments") },
      { title: "Book", url: createPageUrl("Book") },
      { title: "Calendar", url: createPageUrl("Calendar") },
      { title: "Clients", url: createPageUrl("Clients") },
      { title: "Stylists", url: createPageUrl("StylistPerformance") },
      { title: "Services", url: createPageUrl("ServiceIntelligence") },
      { title: "Products", url: createPageUrl("Products") },
    ]
  },
  {
    title: "Lola Assistant",
    items: [
      { title: "Summary", url: createPageUrl("Dashboard") },
      { title: "Intelligence", url: createPageUrl("LolaIntelligence") },
      { title: "Activity", url: createPageUrl("Dashboard") },
      { title: "Analytics", url: createPageUrl("Analytics") },
      { title: "Forecast", url: createPageUrl("RevenueForecast") },
      { title: "Business Intelligence", url: createPageUrl("BusinessIntelligence") },
    ]
  },
  {
    title: "Campaigns",
    items: [
      { title: "Retention", url: createPageUrl("RetentionEngine") },
      { title: "Outreach", url: createPageUrl("ProactiveOutreach") },
      { title: "Reviews", url: createPageUrl("ReputationManager") },
      { title: "Reputation", url: createPageUrl("ReputationManager") },
      { title: "Feedback", url: createPageUrl("FeedbackManager") },
      { title: "SEO", url: createPageUrl("SEOIntelligence") },
    ]
  },
  {
    title: "Automations",
    items: [
      { title: "Channels", url: createPageUrl("Channels") },
      { title: "Phone Setup", url: createPageUrl("PhoneSetup") },
      { title: "Voice Settings", url: createPageUrl("VoiceSettings") },
      { title: "Widget Demo", url: createPageUrl("ConciergeWidget") },
      { title: "Config", url: createPageUrl("Settings") },
      { title: "Settings", url: createPageUrl("Settings") },
      { title: "Version Log", url: createPageUrl("VersionLog") },
      { title: "System Status", url: createPageUrl("SystemStatus") },
    ]
  },
  {
    title: "Operations",
    items: [
      { title: "Knowledge", url: createPageUrl("KnowledgeBase") },
      { title: "Records", url: createPageUrl("ServiceRecords") },
      { title: "Compliance", url: createPageUrl("ComplianceSummary") },
      { title: "AI Safety", url: createPageUrl("AISafety") },
      { title: "Marketplace", url: createPageUrl("MarketplaceReadiness") },
      { title: "Onboard New", url: createPageUrl("SaasOnboarding") },
    ]
  }
];

export default function Layout({ children, currentPageName }) {
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = React.useState(false);

  const toggleMenu = React.useCallback(() => {
    setIsMenuOpen(prev => !prev);
  }, []);

  return (
    <PlatformProvider>
    <div className="min-h-screen flex flex-col bg-black text-white">
      {/* Top Bar */}
      <header className="fixed top-0 left-0 right-0 z-[60] bg-black border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between">
          <button
            onClick={toggleMenu}
            type="button"
            aria-label={isMenuOpen ? "Close menu" : "Open menu"}
            className="relative z-[70] text-white/60 hover:text-white active:text-white transition-colors text-xs sm:text-sm tracking-wide min-w-[56px] min-h-[56px] flex items-center justify-center -ml-2 touch-manipulation select-none"
            style={{ WebkitTapHighlightColor: 'transparent' }}
          >
            {isMenuOpen ? "Close" : "Menu"}
          </button>

          <Link to={createPageUrl("Dashboard")} className="text-base sm:text-xl font-light tracking-[0.2em] text-white hover:text-white/80 transition-colors">
            PESKOI
          </Link>

          <div className="w-11 sm:w-16" />
        </div>
      </header>

      {/* Slide-out Menu */}
      {isMenuOpen && (
        <div 
          className="fixed inset-0 z-50 animate-fadeIn" 
          onClick={toggleMenu}
          style={{ animationDuration: '0.2s' }}
        >
          <div
            className="absolute inset-0 bg-black/80 backdrop-blur-md transition-opacity duration-300"
          />

          <nav 
            className="absolute top-0 left-0 bottom-0 w-[85vw] max-w-[280px] sm:max-w-[320px] bg-black border-r border-white/[0.08] overflow-y-auto animate-slideIn"
            onClick={(e) => e.stopPropagation()}
            style={{ animationDuration: '0.4s' }}
          >
            <div className="pt-16 sm:pt-20 pb-20 px-6 sm:px-8">
              {navigationSections.map((section, idx) => (
                <div key={section.title} className={idx > 0 ? "mt-8 sm:mt-10" : ""}>
                  <div className="text-[9px] sm:text-[10px] text-white/30 tracking-[0.2em] uppercase mb-4 font-light">
                    {section.title}
                  </div>
                  {section.items.map((item) => (
                    <Link
                      key={item.title}
                      to={item.url}
                      onClick={toggleMenu}
                      className={`block py-2.5 text-sm tracking-wide transition-all duration-200 min-h-[40px] flex items-center touch-manipulation font-light ${
                        location.pathname === item.url
                          ? "text-white"
                          : "text-white/50 hover:text-white/90"
                      }`}
                      style={{ 
                        WebkitTapHighlightColor: 'transparent',
                        transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)'
                      }}
                    >
                      {item.title}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </nav>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 pt-14 sm:pt-16">
        <div className="w-full">
          {children}
        </div>
      </main>

      {/* Legal Footer */}
      <footer className="border-t border-white/[0.08] py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-white/40">
            <Link to={createPageUrl("Terms")} className="hover:text-white/60 transition-colors">
              Terms
            </Link>
            <Link to={createPageUrl("Privacy")} className="hover:text-white/60 transition-colors">
              Privacy
            </Link>
            <Link to={createPageUrl("AIPolicy")} className="hover:text-white/60 transition-colors">
              AI Policy
            </Link>
            <Link to={createPageUrl("AISafety")} className="hover:text-white/60 transition-colors">
              AI Safety
            </Link>
            <Link to={createPageUrl("SquareDisclaimer")} className="hover:text-white/60 transition-colors">
              Square
            </Link>
            <Link to={createPageUrl("AcceptableUse")} className="hover:text-white/60 transition-colors">
              Acceptable Use
            </Link>
            <Link to={createPageUrl("DataPolicy")} className="hover:text-white/60 transition-colors">
              Data
            </Link>
            <Link to={createPageUrl("ComplianceSummary")} className="hover:text-white/60 transition-colors">
              Compliance
            </Link>
          </div>
        </div>
      </footer>

      </div>
      </PlatformProvider>
      );
      }