import { calendarUrl } from "@/lib/calendar";
import { Copy } from "./sign-in/sign-in";
import { Disclosure, Form } from "./ui";

export function CalendarSettings({calendarKey,open}:{calendarKey:string|null;open:boolean}) {
  const url=calendarKey?calendarUrl(calendarKey):null;
  return <Disclosure title="Google Calendar and reminders" open={open}>
    <div className="stack">
      <p className="muted">Subscribe in Google Calendar on desktop using Other calendars → From URL. The private feed includes your open follow-ups, meetings and assigned project kickoffs. Google controls when subscribed calendars refresh.</p>
      <p className="muted">For a meeting that needs a notification, choose Add to Google Calendar next to it and set a reminder when saving the event.</p>
      {url&&<div><Copy value={url} label="Copy private calendar URL"/></div>}
      <div className="row">
        <Form op="calendarKey"><button className="secondary">{calendarKey?"Replace calendar link":"Enable calendar link"}</button></Form>
        {calendarKey&&<Form op="calendarRevoke"><button className="secondary">Disable calendar link</button></Form>}
      </div>
      {calendarKey&&!url&&<p className="notice">Configure BETTER_AUTH_URL and BETTER_AUTH_SECRET to publish the feed.</p>}
    </div>
  </Disclosure>;
}
