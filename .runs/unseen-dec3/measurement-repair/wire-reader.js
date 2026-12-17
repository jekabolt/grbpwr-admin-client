export function unpack(bytes) {
 const b=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),strings=[],refs=[];let n=0;const decoder=new TextDecoder();
 const u=()=>{const v=b.getUint32(n,true);n+=4;return v;};
 function str(){const id=u();if(id<strings.length)return strings[id];if(id!==strings.length)throw Error('Invalid string index');const size=u(),s=decoder.decode(bytes.subarray(n,n+size));n+=size;strings.push(s);return s;}
 function read(){const tag=bytes[n++];
  if(tag===0)return null;if(tag===1)return undefined;if(tag===2||tag===3)return tag===3;
  if(tag===4){const x=b.getFloat64(n,true);n+=8;return x;}
  if(tag===5)return str();if(tag===6)return refs[u()];
  const id=refs.length;refs.push(null);let x,length;
  if(tag===7){length=u();x=refs[id]=new Array(length);for(let i=0;i<length;i++)x[i]=read();}
  else if(tag===8){length=u();x=refs[id]=new Set();while(length--)x.add(read());}
  else if(tag===9){length=u();x=refs[id]=new Map();while(length--)x.set(read(),read());}
  else if(tag===10){length=u();x=b.buffer.slice(b.byteOffset+n,b.byteOffset+n+length);n+=length;}
  else if(tag===11){const type=str(),offset=u(),size=u(),buffer=read(),ctor=globalThis[type];if(type==='DataView')x=new DataView(buffer,offset,size);else if(ctor?.BYTES_PER_ELEMENT)x=new ctor(buffer,offset,size/ctor.BYTES_PER_ELEMENT);else throw Error('Unsupported typed array '+type);}
  else if(tag===12)x=new Date(read());
  else if(tag===13){length=u();x=refs[id]={};while(length--){const k=str();Object.defineProperty(x,k,{value:read(),writable:true,configurable:true,enumerable:true});}}
  else throw Error('Unknown tag '+tag);
  return refs[id]=x;
 }
 const result=read();if(n!==bytes.length||result.v!==1)throw Error('Incomplete snapshot');return result;
};
