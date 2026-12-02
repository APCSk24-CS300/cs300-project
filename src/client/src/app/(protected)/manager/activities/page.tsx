import { PageHeader } from '@/components/layout/PageHeader';
import { ActivityDiscoveryView } from '@/features/activity-discovery/ActivityDiscoveryView';
export const metadata={title:'Activities | myHCMUS'};
export default function ManagerActivitiesPage(){return <><PageHeader title="Discover activities" description="Browse published activities and their details." /><ActivityDiscoveryView /></>}
