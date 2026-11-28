const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const cp = require('node:child_process');
const main = process.argv[1] && path.basename(process.argv[1]);
if (main === 'storefront-stack.cjs' && process.env.AUDIT_DRIVER) {
  const spawn = cp.spawn;
  cp.spawn = function(command, args, options) {
    if (command === process.execPath && args[0] === 'tooling/storefront-load.cjs') {
      args = [process.env.AUDIT_DRIVER, ...args.slice(1)];
      if (path.basename(path.dirname(process.env.AUDIT_DRIVER)) === 'steady-driver') options = { ...options, timeout: 680000 };
    }
    return spawn.call(this, command, args, options);
  };
}
if (main === 'storefront-load.cjs' && process.env.CRUSTCAPER_HTTPS_TEST_EVIDENCE_DIR) {
  const directory = process.env.CRUSTCAPER_HTTPS_TEST_EVIDENCE_DIR;
  const project = process.env.CRUSTCAPER_HTTPS_TEST_DOCKER_PROJECT;
  if (!/^cc-storefront-[a-f0-9-]{36}$/.test(project)) throw Error('Missing unique local project');
  const events = [];
  const journeys = [];
  const transportErrors = [];
  const socketLastResponse=new WeakMap();
  const route = options => {
    const p = options.path.split('?')[0];
    if (p.endsWith('/menu')) return 'menu';
    if (p.endsWith('/quotes')) return 'quote';
    if (p.endsWith('/web/session')) return 'session';
    if (p.endsWith('/web/orders')) return 'order';
    if (p.endsWith('/payments')) return 'payments';
    if (p.includes('/hosted/pay/')) return 'synthetic_hosted';
    if (p.includes('/web/orders/')) return 'order_read';
    if (p.endsWith('/operator/orders')) return 'kitchen';
    if (p.includes('/operator/sessions')) return 'staff_session';
    return 'other';
  };
  const now = () => Math.round((performance.timeOrigin + performance.now()) * 100) / 100;
  const originalRequest = https.request;
  https.request = function(options, ...args) {
    if (options.hostname !== '127.0.0.1' || options.port !== 443) throw Error('Only local synthetic HTTPS accepted');
    const event = [now(),null,route(options),0];
    events.push(event);
    const req = originalRequest.call(this,options,...args);
    let assignedSocket, idleBeforeReuseMs;
    req.once('socket', socket => {
      assignedSocket=socket;
      const last=socketLastResponse.get(socket);
      idleBeforeReuseMs=last===undefined?null:Math.round(now()-last);
    });
    req.once('response', res => {
      event[3] = res.statusCode;
      res.once('end', () => { event[1] = now(); if(assignedSocket) socketLastResponse.set(assignedSocket,event[1]); });
    });
    req.once('error', error => {
      transportErrors.push({startedUnixMs:event[0],routeClass:event[2],socketReused:!!req.reusedSocket,idleBeforeReuseMs,
        errorCode:/^[A-Z_0-9]{1,64}$/.test(error.code || '') ? error.code : 'unclassified'});
    });
    req.once('close', () => { event[1] ??= now(); });
    return req;
  };
  const mod = require(path.resolve(path.dirname(process.argv[1]), 'storefront-load-journey.cjs'));
  const originalCheckout = mod.runCheckout;
  mod.runCheckout = async function(...args) {
    const row = [now(), null, false];
    journeys.push(row);
    try {
      const order = await originalCheckout(...args);
      row[2] = true;
      return order;
    } finally {row[1] = now();}
  };
  const ids = cp.execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+project,
    '--format','{{.ID}} {{.Label "com.docker.compose.service"}}'],{encoding:'utf8'}).trim().split(/\r?\n/);
  const containers = ids.map(row => {const [id, role]=row.split(' ');return {role,
    image:cp.execFileSync('docker',['inspect','--format','{{.Image}}',id],{encoding:'utf8'}).trim()};});
  const api=ids.find(row=>row.endsWith(' api'))?.split(' ')[0];
  if(!/^[a-f0-9]{12,64}$/.test(api??'')) throw Error('Missing local fixture API');
  const fixtureDigest=cp.execFileSync('docker',['exec',api,'sha256sum','/fixture/classes/com/crustcaper/api/payment/WebCheckoutFixture.class'],
    {encoding:'utf8',timeout:10000}).split(/\s+/)[0];
  if (fixtureDigest !== process.env.AUDIT_FIXTURE_SHA) throw Error('Runtime fixture class differs from the fresh compilation');
  fs.writeFileSync(path.join(directory,'project.json'), JSON.stringify({project,containers,fixtureClassSha256:fixtureDigest}));
  process.once('exit',() => fs.writeFileSync(path.join(directory,'traffic.json'),JSON.stringify({
    fields:['startedUnixMs','endedUnixMs','routeClass','status'],events,
    journeyFields:['startedUnixMs','endedUnixMs','success'],journeys,transportErrors})));
  process.once('exit',() => {
    // The parent Compose process waits for this synchronous, read-only final snapshot.
    const pg=ids.find(row=>row.endsWith(' postgres'))?.split(' ')[0];
    if (!/^[a-f0-9]{12,64}$/.test(pg??'')) return;
    const sql = "SELECT json_build_object('orders',count(*),'distinctQuotes',count(DISTINCT quote_id)," +
      "'paidOrders',count(*) FILTER(WHERE payment_status='paid'),'unpaidOrders',count(*) FILTER(WHERE payment_status='unpaid')," +
      "'attempts',(SELECT count(*) FROM payment_attempts WHERE order_id IN(SELECT id FROM orders WHERE slot_id LIKE 'fixture-load-%'))," +
      "'paidAttempts',(SELECT count(*) FROM payment_attempts WHERE status='paid' AND order_id IN(SELECT id FROM orders WHERE slot_id LIKE 'fixture-load-%'))," +
      "'groupsWithMoreThanOneOrderPerQuote',(SELECT count(*) FROM (SELECT quote_id FROM orders WHERE slot_id LIKE 'fixture-load-%' GROUP BY quote_id HAVING count(*)>1)q)," +
      "'groupsWithMoreThanOneAttempt',(SELECT count(*) FROM (SELECT order_id FROM payment_attempts WHERE order_id IN(SELECT id FROM orders WHERE slot_id LIKE 'fixture-load-%') GROUP BY order_id HAVING count(*)>1)p)) " +
      "FROM orders WHERE slot_id LIKE 'fixture-load-%'";
    const result=cp.spawnSync('docker',['exec',pg,'psql','-XAtq','--no-password','-U','storefront_fixture','-d','storefront_fixture','-c',sql],
      {encoding:'utf8',timeout:10000,windowsHide:true});
    if(result.status===0) fs.writeFileSync(path.join(directory,'final-db.json'), JSON.stringify(JSON.parse(result.stdout.trim())));
  });
}

