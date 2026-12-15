// The two covering plies may have no vertices over the head. Clip the
// projection of the outer triangle against the inner one in barycentric
// coordinates. Height is affine, so one of the intersection polygon's
// vertices realizes the least signed clearance. Use its coordinates
// on each triangle for equal and opposite normal forces.
fn cap_layers(t:Term,v:u32,p:vec3f)->Result {
    let empty=Result(0,vec3f(0),mat3x3f());
    let a=point(t.ids.x,v,p);
    let e=point(t.ids.y,v,p)-a;let f=point(t.ids.z,v,p)-a;
    let face=cross(e,f);let aa=dot(face,face);
    if aa==0.0 {return empty;}
    let n=face*(t.a.w*inverseSqrt(aa));
    let ids=vec3u(t.ids.w,t.info.z,t.info.w);
    let q0=point(ids.x,v,p)-a;let q1=point(ids.y,v,p)-a;let q2=point(ids.z,v,p)-a;
    let h=vec3f(dot(n,q0),dot(n,q1),dot(n,q2));
    if min(h.x,min(h.y,h.z))>=t.b.y {return empty;}
    let u=cross(f,face)/aa;let w=cross(face,e)/aa;
    let s=vec3f(dot(u,q0),dot(u,q1),dot(u,q2));
    let r=vec3f(dot(w,q0),dot(w,q1),dot(w,q2));
    var lines=array<vec3f,3>(s,r,vec3f(1.0)-s-r);
    var poly:array<vec3f,6>;
    poly[0]=vec3f(1,0,0);poly[1]=vec3f(0,1,0);poly[2]=vec3f(0,0,1);
    var count=3u;
    for(var k=0u;k<3u;k++){
        var clipped:array<vec3f,6>;
        var num=0u;
        var start=poly[count-1u];var d=dot(lines[k],start);
        for(var j=0u;j<count;j++){
            let finish=poly[j];let end=dot(lines[k],finish);
            if (d<0.0 && end>0.0) || (d>0.0 && end<0.0) {
                clipped[num]=mix(start,finish,d/(d-end));num++;
            }
            if end>=0.0 {clipped[num]=finish;num++;}
            start=finish;d=end;
        }
        if num<3u {return empty;}
        count=num;poly=clipped;
    }
    var minimum=t.b.y;var beta=vec3f(0);
    for(var j=0u;j<count;j++){
        let height=dot(poly[j],h);
        if height<minimum {minimum=height;beta=poly[j];}
    }
    let depth=t.b.y-minimum;
    if depth<=0.0 {return empty;}
    let i=dot(s,beta);let j=dot(r,beta);
    var weight=0.0;
    if v==t.ids.x {weight=i+j-1.0;}
    if v==t.ids.y {weight=-i;}
    if v==t.ids.z {weight=-j;}
    if v==ids.x {weight=beta.x;}
    if v==ids.y {weight=beta.y;}
    if v==ids.z {weight=beta.z;}
    let stiffness=t.b.z*layer_scale();
    return Result(0.5*stiffness*depth*depth,-stiffness*depth*weight*n,stiffness*weight*weight*outer(n,n));
}
// The rigid head is a disk anchored at a material point. Find the
// lowest point of a moving triangle over that disk. The minimum of a
// linear height occurs at an interior vertex, a rim-edge intersection,
// or the downhill point of the rim. No node at the centre is required.
fn cap_load(t:Term,v:u32,p:vec3f)->Result {
    if t.b.w>0.0 {return cap_layers(t,v,p);}
    let empty=Result(0,vec3f(0),mat3x3f());
    let a=point(t.ids.x,v,p);let b=point(t.ids.y,v,p);let c=point(t.ids.z,v,p);
    let e=b-a;let f=c-a;let normal=cross(e,f);let area=length(normal);
    if area==0.0 {return empty;}
    let n=normal*(t.a.w/area);
    let center=a+t.a.y*e+t.a.z*f;
    let r2=t.b.x*t.b.x;
    let ids=vec3u(t.ids.w,t.info.z,t.info.w);
    var q:array<vec3f,3>;
    q[0]=point(ids.x,v,p)-center;q[1]=point(ids.y,v,p)-center;q[2]=point(ids.z,v,p)-center;
    let h=vec3f(dot(n,q[0]),dot(n,q[1]),dot(n,q[2]));
    if min(h.x,min(h.y,h.z))>=t.b.y || max(h.x,max(h.y,h.z))<0.0 {return empty;}
    var z=t.b.y;
    var contact=vec3f(0);
    var tangent=vec3f(0);
    for(var i=0u;i<3u;i++){
        let j=(i+1u)%3u;
        let u=q[i]-h[i]*n;let w=q[j]-h[j]*n;
        let along=w-u;
        let l2=dot(along,along);
        let offset=dot(u,u)-r2;
        if offset<=0.0 && h[i]<z {z=h[i];contact=q[i];tangent=vec3f(0);}
        let slope=dot(u,along);
        let det=slope*slope-l2*offset;
        if det<0.0 || l2==0.0 {continue;}
        let s=(-slope+select(-1.0,1.0,h[j]<h[i])*sqrt(det))/l2;
        if s<0.0 || s>1.0 {continue;}
        let height=mix(h[i],h[j],s);
        if height<z {
            z=height;contact=mix(q[i],q[j],s);
            // At a rim/edge hit, translating the edge also moves the
            // material point that attains the minimum. Differentiate
            // |u+s*along|^2=r^2 for this root (signed sqrt(det)).
            let radial=u+s*along;
            let rate=select(-1.0,1.0,h[j]<h[i])*sqrt(det);
            tangent=vec3f(0);
            if rate!=0.0 {tangent=radial*((h[i]-h[j])/rate);}
        }
    }
    let g=q[1]-q[0];let k=q[2]-q[0];let plane=cross(g,k);
    let dn=dot(n,plane);
    if dn==0.0 {return empty;}
    let tilt=plane-dn*n;
    var rim=vec3f(0);
    if dot(tilt,tilt)>0.0 {rim=normalize(tilt)*sign(dn)*t.b.x;}
    let height=dot(plane,q[0]-rim)/dn;
    if height<z {
        let d=rim+height*n-q[0];
        let u=dot(n,cross(d,k))/dn;let w=dot(n,cross(g,d))/dn;
        if u>=0.0 && w>=0.0 && u+w<=1.0 {z=height;contact=rim+height*n;tangent=tilt/dn;}
    }
    let depth=t.b.y-z;
    if depth<=0.0 {return empty;}
    // The projected height gradient of the contact relative to the
    // centre is n+tangent. Axis rotation adds a moment. Distribute
    // that part through the signed barycentrics in the support plane.
    let d=contact-q[0];
    let u=dot(n,cross(d,k))/dn;let w=dot(n,cross(g,d))/dn;
    let lower=contact+(center-a)-z*tangent;
    let i=dot(n,cross(lower,f))*t.a.w/area;
    let j=dot(n,cross(e,lower))*t.a.w/area;
    var grad=vec3f(0);
    if v==t.ids.x {grad=(i+j-1.0)*n-t.a.x*tangent;}
    if v==t.ids.y {grad=-i*n-t.a.y*tangent;}
    if v==t.ids.z {grad=-j*n-t.a.z*tangent;}
    if v==ids.x {grad=(1.0-u-w)*(n+tangent);}
    if v==ids.y {grad=u*(n+tangent);}
    if v==ids.z {grad=w*(n+tangent);}
    let stiffness=t.b.z*layer_scale();
    // The disk is rigid. Only the space from the solid top to the
    // mid-surface can compress. Reuse the solver's logarithmic contact
    // energy for that thickness, including during the line search.
    let margin=t.c.x;
    if margin>0.0 && stiffness>0.0 {
        // A predictor or a triangle sliding onto the rim can already
        // be inside. Continue the energy quadratically where a spring
        // displacement costs only the line search tolerance (in joules).
        let cutoff=min(0.5*margin,sqrt(2.0*1e-9/stiffness));
        let clear=margin-depth;
        let delta=min(clear-cutoff,0.0);
        let b=barrier(max(clear,cutoff),margin,stiffness);
        let energy=b.x+delta*(b.y+0.5*delta*b.z);
        return Result(energy,(b.y+delta*b.z)*grad,b.z*outer(grad,grad));
    }
    return Result(0.5*stiffness*depth*depth,-stiffness*depth*grad,stiffness*outer(grad,grad));
}

