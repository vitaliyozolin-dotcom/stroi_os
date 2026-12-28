import {useEffect, useRef} from 'react';
import {mountVisits} from './visitPanel.js';

export default function SiteVisits(){
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(host.current) return mountVisits(host.current);
  },[]);
  return <div ref={host} className="ar-visits"/>;
}
