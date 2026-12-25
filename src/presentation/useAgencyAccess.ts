import { useState,useEffect } from 'react';
import { requestApi } from '../infrastructure/api-http';

export function useAgencyAccess(candidate?:string) {
  const [reader,setReader]=useState<string>();
  useEffect(()=>{
    let active=true;
    setReader(undefined);
    if(candidate) void requestApi('/api/agency/access',{cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(data=>{if(active && data?.allowed===true)setReader(candidate)}).catch(()=>{});
    return ()=>{active=false};
  },[candidate]);
  return Boolean(candidate && reader===candidate);
}
