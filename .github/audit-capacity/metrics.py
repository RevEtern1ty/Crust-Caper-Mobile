from pathlib import Path
from collections import Counter
from datetime import datetime
import json
import math
import os
import sys

base = Path(os.environ['AUDIT_OUTPUT']).resolve()
def quant(v,q):
    return round(sorted(v)[math.ceil(len(v)*q)-1],2) if v else None

def overlap(rows):
    # Equal time on an ended request frees that unit before another request starts.
    marks=sorted([(a,1) for a,b,*_ in rows if b is not None and b>a] + [(b,-1) for a,b,*_ in rows if b is not None and b>a])
    active=peak=0
    for t,d in marks:
        active+=d
        peak=max(active,peak)
    return peak

def summary(series):
    dest=base/series
    rep=json.loads((dest/'storefront-load.json').read_text())
    raw=json.loads((dest/'traffic.json').read_text())
    assert all(row[1] is not None for row in raw['events'])
    wall_start=datetime.fromisoformat(rep['windowStartedAt'].replace('Z','+00:00')).timestamp()*1000
    # The first menu read is warm-up. The second opens the staggered schedule.
    # Windows wall-clock resolution can differ by one timer tick from performance.timeOrigin.
    start=[r[0] for r in raw['events'] if r[2]=='menu'][1]
    assert abs(start-wall_start)<1000
    duration=rep['actualWindowMs']
    end=start+duration
    # Separate the post-measurement capacity wave from the offered HTTP traffic.
    timed=[row for row in raw['events'] if start<=row[0]<end]
    post=[row for row in raw['events'] if row[0]>=end]
    trips=raw['journeys']
    menu=[r for r in timed if r[2]=='menu']
    assert len(menu)==rep['activity']['menu']['started']
    assert len(trips)==rep['activity']['checkout']['started']
    def hist(rows):
        return dict(sorted(Counter(str(r[3]) for r in rows).items()))
    def per_sec(n): return round(n/(duration/1000),4)
    def rates(rows):
        bins=Counter(math.floor((r[0]-start)/1000) for r in rows)
        values=[bins.get(i,0) for i in range(int(duration/1000))]
        return {'withHTTPResponse':sum(bool(r[3]) for r in rows),'withoutHTTPResponse':sum(not r[3] for r in rows),'responsesPerSecondForStartsInWindow':per_sec(sum(bool(r[3]) for r in rows)),'completedWithHTTPResponseInsideWindow':sum(bool(r[3]) and r[1]<end for r in rows),'peakStartsPerFullSecond':max(values,default=0),'p95StartsPerFullSecond':quant(values,.95),'avgStartedPerSecond':per_sec(len(rows)),'peakOverlap':overlap(rows)}
    client=[r for r in timed if r[2]!='synthetic_hosted']
    keys=set(r[2] for r in timed)
    resources=dest/'resources.jsonl'
    samples=[json.loads(x) for x in resources.read_text().splitlines()] if resources.exists() else []
    samples=[r for r in samples if 'hostCpuPercent' in r]
    host=[r['hostCpuPercent'] for r in samples]
    # Container RSS from the Docker CLI includes the CLI's accounting semantics.
    container_cpu={}
    container_mem={}
    for sample in samples:
        for role,(cpu,mem) in sample['containers'].items():
            container_cpu.setdefault(role,[]).append(float(cpu.rstrip('%')))
            container_mem.setdefault(role,[]).append(mem.split(' / ')[0])
    def memory_mib(size):
        for unit,scale in [('GiB',1024),('MiB',1),('KiB',1/1024),('B',1/1048576)]:
            if size.endswith(unit):
                return float(size[:-len(unit)])*scale
        raise ValueError(size)
    timed_trips=[r for r in trips if start<=r[1]<end and r[2]]
    elapsed=[r[1]-r[0] for r in trips if r[2]]
    minute_windows=[]
    for minute in range(math.ceil(rep['plannedWindowMs']/60000)):
        low=start+60000*minute
        high=min(low+60000,end)
        local_menu=[r for r in menu if low<=r[0]<high]
        local_trips=[r for r in trips if low<=r[0]<high]
        minute_windows.append({'minute':minute+1,'scheduledSpanSeconds':min(60,(rep['plannedWindowMs']-minute*60000)/1000),
            'menuStarts':len(local_menu),'withoutMenuHTTPResponse':sum(not r[3] for r in local_menu),'fullBodyMenu':sum(r[3]==200 for r in local_menu),'conditional304':sum(r[3]==304 for r in local_menu),
            'menuTransportP95Ms':quant([r[1]-r[0] for r in local_menu],.95),
            'journeysStarted':len(local_trips),'paidByDrain':sum(r[2] for r in local_trips),
            'journeyP95Ms':quant([r[1]-r[0] for r in local_trips if r[2]],.95)})
    return {'series':series,'passed':rep['passed'],'windowSec':round(duration/1000,3),'drainMs':rep['drainMs'],
        'windowAnchor':'first measured menu (monotonic clock, after warm-up)','anchorMinusWallStartMs':round(start-wall_start,2),'workload':rep['workload'],'menu':rep['requests']['menu'],'orderCreate':rep['requests']['order_create'],
        'menuStartedPerSecondByStatus':{str(code):per_sec(sum(row[3]==code for row in menu)) for code in sorted({row[3] for row in menu})},
        'sampledResourcePeaks':{role:{'dockerCpuPctOneCore100':max(values),'dockerMemUsageMiB':round(max(memory_mib(x) for x in container_mem[role]),2)} for role,values in container_cpu.items()},
        'checkout':{'started':len(trips),'finishedDuringWindow':len(timed_trips),'meanPaidJourneysPerSecond':per_sec(len(timed_trips)),
                    'peakOverlappingJourneys':overlap(trips),'durationP50Ms':quant(elapsed,.50),'durationP95Ms':quant(elapsed,.95),'durationMaxMs':max(elapsed,default=None)},
        'activity':rep['activity'],'totalHTTPS':dict(started=len(timed),statuses=hist(timed),**rates(timed)),
        'storefrontHTTPS':dict(started=len(client),statuses=hist(client),**rates(client)),
        'routes':{k:dict(started=len(rows),statuses=hist(rows),**rates(rows)) for k in sorted(keys) if (rows:=[r for r in timed if r[2]==k])},
        'persistence':rep.get('persistence'),'capacityWave':rep.get('capacity'),
        'postWindowOrderCalls':dict(peakOverlap=overlap([r for r in post if r[2]=='order']),statuses=hist([r for r in post if r[2]=='order'])),
        'kitchen':rep['kitchen'],'schedulingLateness':rep['schedulingLateness'],'eventLoopDelay':rep['eventLoopDelay'],'errors':rep['errors'],
        'perMinute':minute_windows,'hostResourceSamples':len(samples),'hostCpuPercentRange':[min(host),max(host)] if host else None,
        'otherRunningContainersRange':[min(r['otherRunningContainers'] for r in samples),max(r['otherRunningContainers'] for r in samples)] if samples else None}
for series in sys.argv[1:]:
    report=summary(series)
    (base/series/'metrics.json').write_text(json.dumps(report,indent=2)+'\n')
    print(series,report['passed'],report['totalHTTPS'],report['checkout'],report['capacityWave'])

