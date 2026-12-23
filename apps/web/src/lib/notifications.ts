/** One notification as `/me/notifications` sends it. */
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { rideId?: string; issueId?: string; surveyId?: string; inquiryId?: string; membershipId?: string; requestId?: string; bookingId?: string; sosId?: string; link?: string; ridePlanId?: string; regularId?: string } | null;
  read: boolean;
  createdAt: string;
}

/** The page a notification opens. null = nothing more to see (it is shown in the inbox only). */
export function notificationTarget(n: Pick<NotificationItem, "type" | "data">): string | null {
  const d = n.data ?? {};
  switch (n.type) {
    // RYDO team: a company asked to join, or sent its onboarding form.
    case "ONBOARDING_INQUIRY":
    case "ONBOARDING_FORM":
      return d.inquiryId ? `/platform/inquiries/${d.inquiryId}` : "/platform/inquiries";
    // Company admins
    case "REGISTRATION_REQUEST":
    case "EMPLOYEE_JOINED":
      return "/employees";
    case "DRIVER_APPLICATION":
      return "/drivers";
    case "ISSUE_REPORTED":
      return "/manage/issues";
    case "SOS":
      return "/ops";
    // Employees
    case "CHAT_MESSAGE":
      return d.rideId ? `/messages/${d.rideId}` : "/messages";
    case "SURVEY":
      return "/surveys";
    case "ISSUE_UPDATE":
      return "/issues";
    case "REQUEST_RECEIVED":
      return d.requestId ? `/drive/requests/${d.requestId}` : d.rideId ? `/drive/rides/${d.rideId}` : "/drive";
    case "BOOKING_CANCELLED":
      return d.rideId ? `/drive/rides/${d.rideId}` : "/drive";
    case "DRIVER_APPLICATION_SENT":
      return "/drive";
    case "RIDE_ALERT":
      return d.link?.startsWith("/ride") ? d.link : "/ride";
    case "REGULAR_REQUEST":
      return d.ridePlanId ? `/drive/plans/${d.ridePlanId}` : "/drive";
    case "REGULAR_STOPPED":
      return d.ridePlanId ? "/trips?section=regular" : "/trips";
    case "REGULAR_ACCEPTED":
    case "REGULAR_DECLINED":
    case "REGULAR_BOOKED":
      return "/trips?section=regular";
    case "RIDE_CHANGED":
    case "REQUEST_ACCEPTED":
    case "REQUEST_DECLINED":
    case "REQUEST_REMATCHED":
    case "RIDE_CANCELLED":
    case "RIDE_STARTED":
    case "DRIVER_ARRIVED":
    case "NO_SHOW":
    case "RIDE_COMPLETED":
    case "LONG_STOP":
    case "SOS_ACK":
    case "WAITLIST_MATCHED":
    case "WAITLIST_SEAT":
      return "/trips";
    case "SAFETY_WARNING":
      return "/safety";
    default:
      return null;
  }
}
