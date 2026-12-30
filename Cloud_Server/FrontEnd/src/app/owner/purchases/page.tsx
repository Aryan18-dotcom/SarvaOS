import FeatureGuard from '@/components/FeatureGuard'
import PortalShell from '@/components/PortalShell'
import React from 'react'

export default function OwnerPurcahsesPage() {
    return (
        <PortalShell type="owner">
            <FeatureGuard featureKey="purchaseManagement" title="Purchase Management">
                Hii its the Purcahse here!
            </FeatureGuard>
        </PortalShell>
    )
}