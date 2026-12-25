"""Controlled native DSH HTTP/RPC smoke; requires isolated RC5 web host log."""
import http.cookiejar, json, pathlib, re, sys, time, urllib.request, urllib.error
log=pathlib.Path(sys.argv[1]); base='http://127.0.0.1:18767'
jar=http.cookiejar.CookieJar()
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(jar))
anon=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def read(op,url,body=None):
    req=urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'} if body is not None else {})
    with op.open(req,timeout=15) as r: return r.read()
for _ in range(180):
    lines=log.read_text(errors='replace') if log.exists() else ''
    m=re.search(r'^dsh web: (http[^\s]+)$',lines,re.M)
    if m:
        try: read(opener,m.group(1)); break
        except (urllib.error.URLError,TimeoutError): pass
    time.sleep(1)
else: raise SystemExit('DSH web server did not start in time (fixture only)')
def rpc(op,method,payload):
    envelope={'type':'client-request','rpcId':'controlled-'+method,'method':method,'payload':payload}
    return json.loads(read(op,base+'/agentbridge-workbench/'+method,envelope))
try:
    r=rpc(anon,'snapshot',{})
    assert not r['result']['ok'], 'anonymous read allowed'
except urllib.error.HTTPError as e:
    assert e.code in (401,403),f'unexpected anonymous HTTP status {e.code}'
print('PASS unauthenticated workbench read denied')
s=rpc(opener,'snapshot',{})['result']
assert s['ok'],s
assert s['value']['agents'][0]['name']=='Codex fixture',s
assert s['value']['tasks'][0]['live'] is True,s
assert s['value']['tasks'][0]['status']=='running',s
print('PASS RC5 Host RPC snapshot through native MCP tool pipeline')
d=rpc(opener,'detail',{'delegationId':'d1','afterSeq':0})['result']
assert d['ok'] and d['value']['events'][1]['text']=='Controlled output',d
print('PASS original task event detail')
f=rpc(opener,'detail',{'delegationId':'foreign','afterSeq':0})['result']
assert not f['ok'],f
print('PASS foreign original task refused by controlled MCP server')
