import PortalShell from "@/components/PortalShell";
import FeatureGuard from "@/components/FeatureGuard";

export default function OwnerReportsPage() {
  return (
    <PortalShell type="owner">
      <FeatureGuard featureKey="advancedReports" title="Advanced Reports">
        <div className="topbar">
          <div>
            <div className="eyebrow">ANALYTICS</div>
            <h1 className="page-title">Advanced Reports</h1>
          </div>
        </div>
        {/* Reports content */}
      </FeatureGuard>
    </PortalShell>
  );
}