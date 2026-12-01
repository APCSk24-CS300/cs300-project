import { ActivityRegistrationView } from '@/features/registrations';
export const metadata={title:'Activity | myHCMUS'};
export default async function ManagerActivityPage({params}:{params:Promise<{activityId:string}>}){const {activityId}=await params;return <ActivityRegistrationView activityId={decodeURIComponent(activityId)} />}
