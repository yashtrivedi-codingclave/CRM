import "./style.css";
import type {Metadata} from "next";
export const metadata:Metadata={title:"Codivra CRM",description:"Codivra Solutions sales workspace"};
export default function Layout({children}:{children:React.ReactNode}) {return <html lang="en"><body>{children}</body></html>}
