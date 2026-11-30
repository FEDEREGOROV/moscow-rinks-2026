const mapSearch=document.querySelector('#map-search');
const mapStatus=document.querySelector('#map-status');
const mapItems=document.querySelector('#map-items');
const mapCount=document.querySelector('#map-count');

const map=VenueMap.create('rink-map',[55.751,37.618],10);
if(map){
  const colors={open:'#08775c',upcoming:'#b45b17',pending:'#496779'};
  const points=rinks.map((rink,index)=>{
    const position=rinkCoordinates[index];
    if(!position)return null;
    const type=rink.statusType==='open'?'open':['upcoming','announced'].includes(rink.statusType)?'upcoming':'pending';
    return VenueMap.addPoint(map,position,{
      title:rink.name,
      lines:[rink.address,rink.status,`Взрослый вход: ${rink.adult}`,...(position.approx?['Точка по адресу приблизительная']:[])],
      href:rink.source,
      color:colors[type]
    });
  });
  let initial=true;
  function renderMap(){
    const term=mapSearch.value.trim().toLocaleLowerCase('ru');
    const filtered=rinks.map((rink,index)=>({...rink,index})).filter(rink=>{
      const matches=`${rink.name} ${rink.area} ${rink.address}`.toLocaleLowerCase('ru').includes(term);
      const status=mapStatus.value;
      return matches&&(status==='all'||status==='open'&&rink.statusType==='open'||status==='upcoming'&&['upcoming','announced'].includes(rink.statusType)||status==='pending'&&!['open','upcoming','announced'].includes(rink.statusType));
    });
    const shown=new Set(filtered.map(rink=>rink.index));
    points.forEach((point,index)=>{
      if(!point)return;
      if(shown.has(index))point.marker.addTo(map);
      else point.marker.remove();
    });
    mapItems.innerHTML=filtered.length?filtered.map(rink=>`<button class="map-item" type="button" data-index="${rink.index}"><strong>${escapeHtml(rink.name)}</strong><span>${escapeHtml(rink.area)} · ${escapeHtml(rink.address)}</span><span>${escapeHtml(rink.status)} · ${escapeHtml(rink.adult)}</span></button>`).join(''):'<p class="empty">Ничего не найдено.</p>';
    mapCount.textContent=`${filtered.length} из ${rinks.length}`;
    const coordinates=filtered.map(rink=>points[rink.index]?.lngLat).filter(Boolean);
    if(coordinates.length===1)map.setView(coordinates[0],13);
    else if(coordinates.length>1&&(initial||term||mapStatus.value!=='all')){
      const longitude=coordinates.map(point=>point[0]);
      const latitude=coordinates.map(point=>point[1]);
      map.fitBounds([Math.min(...longitude),Math.min(...latitude),Math.max(...longitude),Math.max(...latitude)],{padding:40,maxZoom:12});
    }
    initial=false;
  }
  mapItems.addEventListener('click',event=>{
    const button=event.target.closest('button[data-index]');
    if(!button)return;
    const point=points[Number(button.dataset.index)];
    if(point)VenueMap.focus(map,point);
  });
  mapSearch.addEventListener('input',renderMap);
  mapStatus.addEventListener('change',renderMap);
  renderMap();
}
