import {mobileUserAgent,type EntryDevice} from "../shared/entry-routing";
export function entryDevice():EntryDevice{
 return {
  width:window.innerWidth,
  mobileAgent:mobileUserAgent(navigator.userAgent),
  touchOnly:navigator.maxTouchPoints>0&&window.matchMedia("(pointer: coarse)").matches&&window.matchMedia("(hover: none)").matches,
  installed:window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true,
 };
}
