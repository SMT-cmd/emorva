/** Always use the approved ribbon mark, not a substitute icon. */
export function BrandMark({size=34,className=""}:{size?:number;className?:string}){
 return <img className={("emorva-brand-mark "+className).trim()} src="/assets/emorva-mark.png" alt="" width={size} height={size}/>;
}
export function BrandWordmark(){
 return <span className="emorva-wordmark">emorva<span className="emorva-wordmark-dot" aria-hidden="true">.</span></span>;
}
export default function BrandLockup({size=34,markClassName=""}:{size?:number;markClassName?:string}){
 return <><BrandMark size={size} className={markClassName}/><BrandWordmark/></>;
}
