const assert=require('assert'),vm=require('vm'),fs=require('fs');
const source=fs.readFileSync('wb-rules/socket_schedules.js','utf8');
function boot(saved={},initial='2026-11-30T04:59:30Z'){
 let now=Date.parse(initial);const values={},rules={},tracks={},commands=[];
 class Clock extends Date {constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
 const dev=new Proxy(values,{set(t,k,v){const old=t[k];t[k]=v;if(old!==v)for(const rule of Object.values(rules))if(rule.whenChanged===k)rule.then(v);return true;}});
 const context={Date:Clock,JSON,isFinite,Array,parseInt,log(){},PersistentStorage:function(){return saved;},dev,
  defineVirtualDevice(id,cfg){for(const [key,cell]of Object.entries(cfg.cells))values[id+'/'+key]=cell.value;},
  defineRule(name,rule){rules[name]=rule;return name;},cron:s=>s,trackMqtt:(topic,fn)=>tracks[topic]=fn,publish:(...a)=>commands.push(a)};
 vm.runInNewContext(source,context);
 return {saved,values,commands,rules,set:(cell,v)=>dev['SocketSchedules/'+cell]=v,
  at(t){now=Date.parse(t);},tick(){rules.socket_schedules_tick.then();},
  report(id,state,age=0){const topics={loggia_plant:'Living Room Loggia Plant Light',window_plant:'Living Room Window Plant Light',loggia_accent:'Living Room Loggia Accent Light'};tracks['zigbee2mqtt/'+topics[id]]({value:JSON.stringify({state,last_seen:now-age})});},
  online(v=true){tracks['zigbee2mqtt/bridge/state']({value:JSON.stringify({state:v?'online':'offline'})});},
  malformed(){tracks['zigbee2mqtt/Living Room Loggia Plant Light']({value:'{bad'});}};
}
let h=boot();assert.equal(h.commands.length,0);assert.equal(h.values['SocketSchedules/loggia_accent_enabled_state'],false);
h.online();h.report('loggia_plant','OFF');h.report('window_plant','OFF');h.at('2026-11-30T05:00:00Z');h.tick();assert.equal(h.commands.length,2);h.tick();assert.equal(h.commands.length,2);
assert(h.commands.every(x=>x[2]===1&&x[3]===false));assert(h.commands.every(x=>JSON.parse(x[1]).state==='ON'));
h=boot();h.set('window_plant_on_time_cmd','09:15');assert.equal(h.commands.length,0);assert.equal(h.saved.window_plant_on,'09:15');
h.set('window_plant_off_time_cmd','09:15');assert.equal(h.values['SocketSchedules/window_plant_off_time_cmd'],'23:00');assert(h.values['SocketSchedules/window_plant_error_state'].includes('Укажите'));
for(const bad of ['24:00','8:00','12:60','undefined',null]){h.set('window_plant_on_time_cmd',bad);assert.equal(h.saved.window_plant_on,'09:15');}
h.set('window_plant_enabled_cmd',false);h.set('loggia_accent_enabled_cmd',true);assert.equal(h.commands.length,0);
let restarted=boot(h.saved);assert.equal(restarted.commands.length,0);assert.equal(restarted.values['SocketSchedules/window_plant_on_time_cmd'],'09:15');assert.equal(restarted.values['SocketSchedules/window_plant_enabled_cmd'],false);assert.equal(restarted.values['SocketSchedules/loggia_accent_enabled_cmd'],true);
for(const mode of ['already','offline','stale','unknown']){h=boot();h.online(mode!=='offline');if(mode!=='unknown'){h.report('loggia_plant',mode==='already'?'ON':'OFF',mode==='stale'?3600000:0);h.report('window_plant',mode==='already'?'ON':'OFF',mode==='stale'?3600000:0);}h.at('2026-11-30T05:00:00Z');h.tick();assert.equal(h.commands.length,0,mode);}
h=boot();h.set('window_plant_on_time_cmd','23:30');h.set('window_plant_off_time_cmd','07:15');h.at('2026-11-30T21:01:00Z');h.tick();assert(h.values['SocketSchedules/window_plant_next_event_state'].includes('01.12 07:15'));
h.online();h.report('window_plant','ON');h.at('2026-12-01T04:15:00Z');h.report('window_plant','ON');h.tick();assert.equal(h.commands.length,1);assert.equal(JSON.parse(h.commands[0][1]).state,'OFF');
h=boot();h.malformed();h.online();h.report('loggia_plant','OFF');for(let i=0;i<100;i++)h.set('loggia_plant_enabled_cmd',i%2===0);assert.equal(h.commands.length,0);
console.log('PASS: Moscow boundaries, three sockets, no startup/settings actuation, persistence, validation, overnight, deduplication and offline/stale guards');
