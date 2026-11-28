from pathlib import Path
import shutil
import os
base = Path(os.environ['AUDIT_OUTPUT']).resolve()
source = Path(os.environ['CANDIDATE_ROOT']).resolve() / 'tooling'
for name, readers, interval, duration, burst in [('higher',200,15000,225000,6),('steady',100,7500,600000,1)]:
    dest = base / (name + '-driver')
    dest.mkdir(exist_ok=True)
    for dep in ['storefront-load-journey.cjs','storefront-load-kitchen.cjs']:
        shutil.copyfile(source / dep, dest / dep)
    driver = (source/'storefront-load.cjs').read_text()
    def swap(before,after):
        global driver
        assert driver.count(before)==1, before
        driver = driver.replace(before,after)
    swap('const readerCount = 50;', f'const readerCount = {readers};')
    swap('const checkoutIntervalMs = 3000;', f'const checkoutIntervalMs = {interval};')
    swap('smoke ? 15000 : 180000', f'smoke ? 15000 : {duration}')
    swap('checkoutArrivalsPerMinute: 20',f'checkoutArrivalsPerMinute: {60000 * burst / interval:g}, checkoutsPerBurst: {burst}, burstIntervalMs: {interval}')
    swap("mode: smoke ? 'smoke' : 'full'", f"mode: smoke ? 'smoke' : '{name}'")
    if burst > 1:
        swap("schedule.push({ kind: 'checkout', offset, index: offset / checkoutIntervalMs });",
            "for (let lane = 0; lane < 6; lane++) {\n      schedule.push({ kind: 'checkout', offset, index: 6 * offset / checkoutIntervalMs + lane });\n    }")
    if name == 'steady':
        swap("() => ({ busy: false })", "(_, index) => ({ busy: false, reads: index % 5 })")
        swap("const cache = reader.etag ?", "reader.reads++;\n  const cache = reader.etag && reader.reads % 5 !== 0 ?")
    (dest/'storefront-load.cjs').write_text(driver,encoding='utf-8')
