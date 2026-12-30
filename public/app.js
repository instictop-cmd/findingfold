/* Findingfold • browser client. All values from people and the API are text, never HTML. */
const main = document.querySelector('#main')
const header = document.querySelector('#header')
const dialog = document.querySelector('#dialog')
const notice = document.querySelector('#notice')
const svgNS = 'http://www.w3.org/2000/svg'
const stages = {question:'Question', researching:'Researching', writing:'Writing', review:'Review', published:'Completed'}
const tabs = {
  overview:['Overview','grid'], notebook:['Notebook','book'], evidence:['Evidence','link'],
  discussion:['Discussion','chat'], tasks:['Tasks','check'], people:['People','people'], releases:['Releases','globe']
}
const state = {user:null, setupRequired:false, google:false, openSignup:false, googleSignup:false, libraryPrivate:false, signupDomains:[], serial:0, next:null}
const enc = encodeURIComponent
const dateFormat = new Intl.DateTimeFormat('en', {day:'numeric', month:'short', year:'numeric'})
const timestamp = new Intl.DateTimeFormat('en', {day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit'})

function make(node, attrs, children) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue
    if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : String(child))
  }
  return node
}
const h = (tag, attrs, ...kids) => make(document.createElement(tag), attrs, kids)
const s = (tag, attrs, ...kids) => make(document.createElementNS(svgNS, tag), attrs, kids)
const div = (cls,...kids) => h('div', {class:cls}, ...kids)
const span = (cls,...kids) => h('span', {class:cls}, ...kids)
const p = (cls,...kids) => h('p', {class:cls}, ...kids)
const heading = (n,...kids) => h('h'+n, {}, ...kids)
const link = (href,cls,...kids) => h('a',{href,class:cls},...kids)
const btn = (text, fn, cls='btn', iconName='') => h('button',{type:'button',class:cls,onclick:fn}, iconName && icon(iconName), text)
const pill = text => span('pill', text)
const kicker = (...kids) => p('kicker', ...kids)
const count = (n, noun, plural=noun+'s') => n+' '+(n === 1 ? noun : plural)
const routeProject = (id, tab='overview', child='') => '#/projects/'+enc(id)+'/'+tab+(child ? '/'+enc(child) : '')
const routeRelease = id => '#/release/'+enc(id)
const apiProject = id => '/api/projects/'+enc(id)
const byline = obj => [obj.author?.name || (typeof obj.author === 'string' && obj.author), date(obj.updatedAt || obj.createdAt || obj.publishedAt)].filter(Boolean).join(' · ')
function date(value, withTime=false) {
  if (!value || Number.isNaN(new Date(value).getTime())) return ''
  return (withTime ? timestamp : dateFormat).format(new Date(value))
}
function initials(name='') {
  return name.trim().split(/\s+/u).slice(0,2).map(part=> Array.from(part)[0] || '').join('').toUpperCase()
}
const paths = {
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M6 18L18 6',
  right:'M4 12h16m-6-6 6 6-6 6', left:'M20 12H4m6-6-6 6 6 6', upRight:'M5 19 19 5M6 5h13v13',
  search:'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0Zm-2 5 6 6',
  book:'M12 6c-3-2-6-2-10-2v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15',
  page:'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6',
  globe:'M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  people:'M13 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM2 20a7 6 0 0 1 14 0M16 4a4 4 0 0 1 0 8M17 14a6 6 0 0 1 5 6',
  link:'M9 15l6-6M8 11l-2 2a4 4 0 0 0 6 6l2-2m-4-10 2-2a4 4 0 0 1 6 6l-2 2',
  chat:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5', check:'M4 12l5 5L20 6',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  bell:'M18 9a6 6 0 0 0-12 0c0 5-2 6-3 8h18c-1-2-3-3-3-8ZM10 20a2.3 2.3 0 0 0 4 0',
  clock:'M3 12a9 9 0 1 1 9 9 9 9 0 0 1-7-3M3 6v6h6M12 7v6l3 2',
  copy:'M9 9h12v12H9zM5 15H3V3h12v2', download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  down:'m6 9 6 6 6-6', back:'M19 6H9a5 5 0 0 0 0 10h11M15 11l5 5-5 5',
  monitor:'M3 4h18v12H3zM8 20h8M12 16v4',
  sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41',
  moon:'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z'
}
function icon(name) {
  return s('svg',{class:'icon',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.75,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'},
    s('path',{d:paths[name]}))
}
function mark() {
  return s('svg',{class:'mark',viewBox:'0 0 42 42','aria-hidden':'true',fill:'none'},
    s('path',{d:'M1 7 18 2v33L1 40Z',fill:'currentColor'}),
    s('path',{d:'M24 7 41 2v33l-17 5Z',fill:'#555555'}),
    s('path',{d:'M8 11 21 7v28L8 39zM31 4 18 8v27l13-4z',stroke:'#ffffff','stroke-width':'1.5'}))
}
// A ruled surface drawn in the browser, with registration marks like an engraved plate.
function plate(small=false) {
  const group = s('g',{transform:'translate(230 160) rotate(-24)',fill:'none',stroke:'#111111','stroke-width':1.12})
  for (let i=0; i<60; i++) {
    const t = i*Math.PI/30
    const x = 110*Math.cos(t), y = 59*Math.sin(t)
    const angle = 45*Math.sin(t) - 20*Math.cos(t)
    group.append(s('ellipse',{cx:x,cy:y,rx:42+14*Math.cos(2*t),ry:68+12*Math.sin(2*t),transform:'rotate('+angle+' '+x+' '+y+')'}))
  }
  return s('svg',{class:'plate'+(small?' small':''),viewBox:'0 0 460 320',fill:'none','aria-hidden':'true'},
    s('g',{stroke:'#6d6d6d','stroke-width':.8},
      s('path',{d:'M16 30h16m-8-8v16M428 290h16m-8-8v16M16 290h16m-8-8v16M428 30h16m-8-8v16'}),
      s('path',{d:'M20 160H440M230 12v296M35 259 421 61','stroke-dasharray':'2 5'})),
    s('circle',{class:'mint-sun',cx:127,cy:103,r:63,fill:'#d0d0d0'}),
    group,
    s('circle',{cx:375,cy:208,r:15,fill:'#ffffff',stroke:'#111111','stroke-width':1.5}),
    s('circle',{cx:231,cy:161,r:6,fill:'#111111'}))
}
function spine(text) {
  const v = Array.from(String(text)).reduce((total,c)=>total+c.codePointAt(0),0)
  const g = s('g',{stroke:'#232323','stroke-width':'0.8',fill:'none'})
  for (let i=0; i<14; i++) {
    g.append(s('ellipse',{cx:31,cy:34,rx:16,ry:6+i*.5,transform:'rotate('+((i*(13+v%9)))+' 31 34)'}))
  }
  return s('svg',{class:'spine',viewBox:'0 0 56 68','aria-hidden':'true'},
    s('rect',{width:56,height:68,rx:3,fill:['#d8d8d8','#e0e0e0','#d7d7d7','#e2e2e2'][v%4]}),
    s('path',{d:'M6 0v68',stroke:'#181818','stroke-opacity':.38}),g)
}
function empty(iconName,title,text,action) {
  return div('empty',span('empty-icon',icon(iconName)),div('empty-copy',heading(3,title),p('muted',text)),action)
}
function tell(text) {
  notice.textContent = text
  clearTimeout(tell.timer)
  tell.timer = setTimeout(()=>{ notice.textContent='' },4800)
}
async function request(path, method='GET', body) {
  const opts = {method, credentials:'same-origin', cache:'no-store', headers:{Accept:'application/json'}}
  if (body !== undefined) {
    opts.headers['Content-Type']='application/json'
    opts.body=JSON.stringify(body)
  }
  let response
  try { response=await fetch(path,opts) } catch {
    throw new Error('Could not reach the workspace. Check your connection and try again.')
  }
  let data
  try { data=await response.json() } catch {
    throw new Error('The workspace returned an unexpected response. Please try again.')
  }
  if (!response.ok) {
    const message=typeof data.error==='string' ? data.error : 'Your change could not be saved.'
    throw Object.assign(new Error(message),{status:response.status,code:data.code,data})
  }
  return data
}
const post = (path,body) => request(path,'POST',body)
const patch = (path,body) => request(path,'PATCH',body)
function go(hash) {
  if (location.hash === hash) route()
  else location.hash=hash
}
function setPage(title,...elements) {
  document.title=title+' · Findingfold'
  main.replaceChildren(...elements)
  main.removeAttribute('aria-busy')
  if(state.rendered) main.focus({preventScroll:true})
  state.rendered=true
  window.scrollTo(0,0)
}
function failure(err) {
  setPage('Unable to open',div('short-page', kicker('Findingfold'),
    heading(1,err.status===404 ? 'Page not found' : 'Couldn’t open this page'),p('muted',err.message),
    div('actions',btn('Try again',()=>route(),'btn primary'),link(state.user?'#/desk':'#/library','btn','Go back home'))))
}
function authHref() { return state.setupRequired?'#/setup':'#/signin' }
function authText() { return state.setupRequired?'Set up workspace':'Sign in' }
const themeOptions=[['system','System','monitor'],['light','Light','sun'],['dark','Dark','moon']]
function syncThemeSwitchers() {
  const api=window.FindingfoldTheme
  if (!api) return
  const index=Math.max(0,themeOptions.findIndex(option=>option[0]===api.preference()))
  document.querySelectorAll('.theme-switcher').forEach(group=>{
    group.style.setProperty('--theme-option',String(index))
    group.querySelectorAll('.theme-option').forEach((button,i)=>{
      const active=i===index
      button.setAttribute('aria-checked',active?'true':'false')
      button.tabIndex=active?0:-1
    })
  })
}
function themeSwitcher() {
  const api=window.FindingfoldTheme
  let active=Math.max(0,themeOptions.findIndex(option=>option[0]===(api?.preference?.()||'system')))
  const group=div('theme-switcher')
  group.setAttribute('role','radiogroup')
  group.setAttribute('aria-label','Color theme')
  const thumb=span('theme-thumb')
  thumb.setAttribute('aria-hidden','true')
  group.style.setProperty('--theme-option',String(active))
  const buttons=themeOptions.map(([value,label,symbol],i)=>{
    const button=h('button',{type:'button',class:'theme-option',role:'radio','aria-checked':i===active?'true':'false',
      'aria-label':'Switch to '+label.toLowerCase()+' theme',title:label+' theme',tabIndex:i===active?0:-1},icon(symbol))
    button.addEventListener('click',()=>select(value))
    return button
  })
  function select(value) {
    const index=themeOptions.findIndex(option=>option[0]===value)
    if (index<0) return
    active=index
    api?.set?.(value)
    group.style.setProperty('--theme-option',String(active))
    buttons.forEach((button,i)=>{
      const current=i===active
      button.setAttribute('aria-checked',current?'true':'false')
      button.tabIndex=current?0:-1
    })
  }
  group.addEventListener('keydown',event=>{
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const next=(active+(event.key==='ArrowRight'?1:-1)+themeOptions.length)%themeOptions.length
    select(themeOptions[next][0])
    buttons[next].focus()
  })
  group.append(thumb,...buttons)
  return group
}
window.FindingfoldTheme?.onChange?.(()=>syncThemeSwitchers())
function libraryLabel() { return state.libraryPrivate?'Campus library':'Public library' }
function nav(current) {
  const user=state.user
  const navlink=(key,href,label,symbol)=>h('a',{class:'navlink '+key,href,title:label,'aria-label':label,
    'aria-current':current===key?'page':null},icon(symbol),span('',label))
  const appearance=div('appearance',span('tiny','Appearance'),themeSwitcher())
  const account=user && h('details',{class:'account'},
    h('summary',{'aria-label':'Account menu'},span('avatar',initials(user.name)),span('nav-name',user.name),icon('down')),
    div('account-menu',h('strong',{},user.name),p('muted',user.email),pill(user.role),appearance,
      btn('Change password',()=>{ account.open=false; changePassword() },'menu-action','lock'),
      user.role==='admin' && btn('Invite researcher',()=>{ account.open=false; invite() },'menu-action','people'),
      user.role==='admin' && btn('Admin dashboard',()=>{ account.open=false; go('#/admin') },'menu-action','lock'),
      btn('Sign out',async()=>{
        account.open=false
        try {
          if (replyDrafts.size && !window.confirm('Sign out and discard unsent replies?')) return
          await post('/api/auth/logout',{})
          replyDrafts.clear()
          state.user=null
          state.next=null
          main.replaceChildren()
          go('#/library')
          tell('Signed out.')
        } catch(err){ tell(err.message) }
      },'menu-action','left')))
  const preferences=!user && h('details',{class:'account'},
    h('summary',{'aria-label':'Appearance',title:'Appearance'},icon('monitor'),icon('down')),
    div('account-menu',appearance))
  header.replaceChildren(div('wrap mast',
    link(user?'#/desk':'#/library','brand',mark(),'Findingfold'),
    user && h('nav',{'aria-label':'Main'},navlink('desk','#/desk','My projects','grid'),
      navlink('library','#/library','Discover','globe'),
      navlink('contributions','#/contributions','My contributions','chat'),
      navlink('notifications','#/notifications','Notices','bell')),
    div('mast-right',
      !user && !['library','signin','setup'].includes(current) && link(authHref(),'btn primary small-btn',authText()),
      account || preferences)))
}
document.addEventListener('click',event=>{
  document.querySelectorAll('details.account[open],details.project-actions[open]').forEach(menu=>{
    if (!menu.contains(event.target)) menu.open=false
  })
})
document.addEventListener('keydown',event=>{
  if (event.key==='Escape') {
    const menu=document.querySelector('details.account[open],details.project-actions[open]')
    if (menu) { menu.open=false; menu.querySelector('summary').focus() }
  }
})
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault(); main.focus()})

/* Shared form mechanics. Values stay in the DOM on request failures, including stale revisions. */
let fieldId=0
function field(name,label,options={}) {
  const {type='text',value='',help,required=true,rows=4,choices,...attrs}=options
  const id='field-'+(++fieldId)
  const props={id,name,required,'aria-describedby':help?id+'-hint':null,...attrs}
  let input
  if (choices) {
    input=h('select',props,Object.entries(choices).map(([k,v])=>h('option',{value:k},v)))
    input.value=value
  } else if (type==='textarea') {
    input=h('textarea',{...props,rows}, value)
  } else input=h('input',{type,...props,value})
  return div('field',h('label',{for:id},label),input,help&&p('hint',h('span',{id:id+'-hint'},help)))
}
function checkbox(name,value,label,required=false) {
  return h('label',{class:'choice'},h('input',{type:'checkbox',name,value,required}),span('choice-copy',label))
}
function form(content,submitText,submit,{cancel=false,primary='primary',className=''}={}) {
  const error=div('form-error')
  error.setAttribute('role','alert')
  error.tabIndex=-1
  const submitButton=h('button',{type:'submit',class:'btn '+primary},submitText)
  const el=h('form',{class:'form '+className,method:'post'},content,error,
    div('form-actions',cancel&&btn('Cancel',dismiss,'btn plain'),submitButton))
  el.addEventListener('submit',async event=>{
    event.preventDefault()
    if (el.dataset.saving) return
    const data=new FormData(el)
    error.replaceChildren()
    const controls=Array.from(el.elements).filter(e=>!e.disabled)
    controls.forEach(e=>{e.disabled=true})
    el.dataset.saving='1'
    el.setAttribute('aria-busy','true')
    submitButton.textContent='Working…'
    try {
      await submit(Object.fromEntries(data),data,el)
    } catch(err) {
      error.textContent=err.message
      if (err.status===401 && state.user) error.append(' Copy any unsaved text before signing back in.')
      if (err.code==='room_limit') {
        const projectId=/^#\/projects\/([a-zA-Z0-9_-]{1,128})(?:\/|$)/.exec(location.hash)?.[1]
        error.append(p('limit-hint','Nothing was saved. Your text is still in this form. Copy it before leaving. You can export this room and continue in a new room if you need more space.'))
        if(projectId)error.append(h('a',{href:apiProject(projectId)+'/export',class:'text-link',download:''},icon('download'),'Export this room'))
      }
      error.focus()
    } finally {
      delete el.dataset.saving
      el.removeAttribute('aria-busy')
      controls.forEach(e=>{e.disabled=false})
      submitButton.textContent=submitText
    }
  })
  return el
}
function popup(title,content,wide=false) {
  dialog.className=wide?'wide':''
  delete dialog.dataset.dirty
  dialog.replaceChildren(div('dialog-head',h('h2',{id:'dialog-title'},title),
    h('button',{class:'icon-btn',type:'button','aria-label':'Close dialog',onclick:dismiss},icon('close'))),content)
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop=0
  const first=dialog.querySelector('input:not([readonly]),textarea:not([readonly]),select')
  if(first) first.focus({preventScroll:true})
}
function closePopup() {
  if (dialog.open) dialog.close()
  dialog.replaceChildren()
  delete dialog.dataset.dirty
}
function canDismiss() {
  if (dialog.querySelector('[data-saving]')) return false
  return !dialog.dataset.dirty || window.confirm('Discard your unsaved changes?')
}
function dismiss() { if (canDismiss()) closePopup() }
dialog.addEventListener('input',()=>{ dialog.dataset.dirty='1' })
dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss()})
// Private replies survive in-app navigation only, never persisted to shared browser storage.
const replyDrafts=new Map()
window.addEventListener('beforeunload',event=>{
  if (dialog.dataset.dirty || replyDrafts.size) {event.preventDefault();event.returnValue=''}
})
function done(message,href) {
  closePopup()
  tell(message)
  href ? go(href) : route()
}
function confirmAction(title,description,action,fn,danger=true) {
  popup(title,form(p('muted',description),action,fn,{cancel:true,primary:danger?'danger':'primary'}))
}
function copyButton(text,label='Copy link') {
  return btn(label, async event=>{
    const button=event.currentTarget
    try {
      await navigator.clipboard.writeText(text)
      button.replaceChildren(icon('check'),'Copied')
      setTimeout(()=>{button.replaceChildren(icon('copy'),label)},2200)
    } catch {
      const input=h('input',{value:text,readonly:true,'aria-label':'Select and copy manually'})
      button.replaceWith(div('field',p('hint','Select and copy this text:'),input))
      input.focus()
      input.select()
    }
  },'btn small-btn','copy')
}
function citationDownload(item,url) {
  return btn('Download citation (CSL JSON)',()=>{
    const iso=new Date(item.publishedAt).toISOString().slice(0,10)
    const data=[{
      id:'findingfold-'+item.id,
      type:'report',
      title:item.title,
      author:(item.authors || [item.author]).map(literal=>({literal})),
      issued:{'date-parts':[iso.split('-').map(Number)]},
      publisher:'Findingfold',
      URL:url
    }]
    const file=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json;charset=utf-8'})
    const href=URL.createObjectURL(file)
    const a=h('a',{href,download:'findingfold-citation-'+item.id+'.json',hidden:true})
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(href),10000)
  },'btn small-btn','download')
}
function changePassword() {
  popup('Change password',form([
    field('currentPassword','Current password',{type:'password',autocomplete:'current-password',maxlength:128}),
    field('newPassword','New password',{type:'password',autocomplete:'new-password',minlength:12,maxlength:128,help:'Use 12–128 characters.'})
  ],'Save new password',async data=>{
    await post('/api/auth/password',data)
    closePopup()
    state.user=null
    go('#/signin')
    tell('Password changed. Sign in again.')
  },{cancel:true}))
}
function invite() {
  popup('Invite a researcher',form([
    p('muted','Create a one-time code for a new workspace account. You’ll share it yourself. Project access is granted separately.'),
    field('email','Researcher email',{type:'email',maxlength:254,autocomplete:'off'})
  ],'Create invitation',async data=>{
    const {token}=await post('/api/auth/invite',data)
    const href=location.origin+'/#/register'
    popup('Invitation ready',div('stack',
      p('muted','Share this privately with '+data.email+'. The code expires in 48 hours and works once. No email has been sent.'),
      field('token','Invite code',{value:token,readonly:true,autocomplete:'off'}),
      div('actions',copyButton('Join Findingfold at '+href+' using '+data.email+' and this invite code: '+token,'Copy invitation'),
        btn('Done',()=>done('Invitation created.'),'btn primary small-btn'))))
  },{cancel:true}))
}
function adminCard(title,symbol,status,copy,actionLabel,onAction) {
  return h('section',{class:'module'},div('module-title',icon(symbol),heading(3,title),pill(status)),
    p('muted',copy),div('actions',btn(actionLabel,onAction,'btn small-btn','edit')))
}
async function adminPage() {
  const {users,invitations,settings}=await request('/api/admin/dashboard')
  const signupEditor=()=>{
    const openChoice=checkbox('openSignup','yes','Allow people to create a password account from the Join workspace page without an invitation.')
    if (settings.openSignup) openChoice.querySelector('input').checked=true
    const googleChoice=checkbox('googleSignup','yes','Let college accounts sign in with Google and create their account automatically, with no invitation.')
    if (settings.googleSignup) googleChoice.querySelector('input').checked=true
    const privateChoice=checkbox('libraryPrivate','yes','Require sign-in to browse the library and open releases. Turn this off when the workspace opens to outside readers.')
    if (settings.libraryPrivate) privateChoice.querySelector('input').checked=true
    popup('Signup settings',form([
      p('muted','These are separate paths. The Google option applies to verified college Google accounts. The password option applies to the Join workspace form. Both can be limited to college email domains, and you can turn both off to stay invitation-only.'),
      googleChoice,openChoice,privateChoice,
      field('signupDomains','Allowed email domains (optional)',{required:false,value:settings.signupDomains,maxlength:500,
        placeholder:'srmap.edu.in, students.srmap.edu.in',help:'Comma-separated domains. For Google sign-in, leaving this blank uses the deployment’s allowed college domains. For password signup, blank allows any email.'})
    ],'Save signup settings',async data=>{
      await post('/api/auth/signup-settings',{openSignup:data.openSignup==='yes',googleSignup:data.googleSignup==='yes',libraryPrivate:data.libraryPrivate==='yes',signupDomains:data.signupDomains})
      done('Signup settings saved.')
    },{cancel:true}))
  }
  const policyEditor=()=>popup('Policy and retention settings',form([
    p('muted','These details appear on the public Privacy policy, Terms of use, and Data retention pages.'),
    field('operator','Workspace or operator name',{maxlength:120,value:settings.policyOperator}),
    field('contactEmail','Privacy contact email (optional)',{required:false,type:'email',maxlength:254,value:settings.policyContactEmail,
      help:'Shown to people who need help or want data removed.'}),
    field('retentionDays','Retention review period (days)',{type:'number',min:30,max:3650,value:String(settings.retentionDays),
      help:'How often the operator reviews archived or inactive data. Use 30 to 3650 days.'})
  ],'Save policy settings',async data=>{
    await post('/api/auth/policy-settings',{operator:data.operator,contactEmail:data.contactEmail,retentionDays:Number(data.retentionDays)})
    done('Policy settings saved.')
  },{cancel:true}))
  const toggleAccess=user=>confirmAction(user.suspended?'Restore access?':'Suspend access?',user.suspended?
    user.name+' will be able to sign in again. They will need to sign in again on every device.':
    user.name+' will be signed out and blocked from signing in. Their projects, memberships, and work stay intact.',
    user.suspended?'Restore access':'Suspend access',async()=>{
      await post('/api/auth/'+(user.suspended?'reactivate':'suspend'),{email:user.email})
      done(user.suspended?'Researcher access restored.':'Researcher access suspended.')
    },!user.suspended)
  const domainCopy=settings.signupDomains?' Allowed domains: '+settings.signupDomains+'.':' No domain limit set.'
  const signupStatus=[settings.googleSignup&&'Google open',settings.openSignup&&'Password open'].filter(Boolean).join(', ')||'Invite only'
  const libraryCopy=settings.libraryPrivate?' The campus library requires sign-in.':' The public library is readable without an account.'
  const signupCopy=[
    settings.googleSignup?'College accounts can join automatically with Google sign-in.':'Google sign-in needs an invitation.',
    settings.openSignup?'Password signup is open from the Join page.':'Password signup needs an invitation.',
  ].join(' ')+domainCopy+libraryCopy
  setPage('Admin dashboard',
    sectionTitle('Admin dashboard','Manage workspace accounts, invitations, signup rules, and public policies.',
      btn('Invite researcher',invite,'btn primary','people')),
    div('modules',
      adminCard('Self-signup','people',signupStatus,signupCopy,'Signup settings',signupEditor),
      adminCard('Policy and retention','lock','Every '+settings.retentionDays+' days',
        'Set the operator name, privacy contact, and retention review period shown on the public policy pages.',
        'Edit policies',policyEditor)),
    div('admin-block',sectionTitle('All accounts',count(users.length,'account')+' in this workspace.')),
    div('members',users.map(user=>div('person',span('avatar',initials(user.name)),
      div('person-name',h('strong',{},user.name,user.id===state.user.id?' (you)':''),
        p('tiny',user.email+' · joined '+date(user.createdAt)+' · '+count(user.projectCount,'project'))),
      user.role==='admin'?pill('Admin'):[
        pill(user.suspended?'Suspended':'Active'),
        btn(user.suspended?'Restore access':'Suspend access',()=>toggleAccess(user),'btn small-btn')
      ]))),
    div('admin-block',sectionTitle('Pending invitations','Unused invitation codes that have not expired yet.')),
    invitations.length?div('members',invitations.map(invitation=>div('person',span('avatar',icon('people')),
      div('person-name',h('strong',{},invitation.email),
        p('tiny','Invited by '+invitation.invitedBy+' · expires '+date(invitation.expiresAt,true))),
      pill('Pending')))):
      empty('people','No pending invitations','Create an invitation when you want to add someone manually.'))
}

function policySection(title,...content) {
  return [heading(3,title),...content]
}
function policyList(items) {
  return h('ul',{},items.map(item=>h('li',{},item)))
}
async function policyPage(kind) {
  const {policy}=await request('/api/workspace-policy')
  const contact=policy.contactEmail||'your workspace administrator'
  const days=policy.retentionDays
  const updated=policy.updatedAt?' · Last updated '+date(policy.updatedAt):''
  const titles={privacy:'Privacy policy',terms:'Terms of use',retention:'Data retention'}
  let blocks=[]
  if (kind==='privacy') {
    blocks=[
      policySection('Who runs this workspace',
        p('','{operator} runs this workspace. For privacy questions or data requests, contact {contact}.'.replace('{operator}',policy.operator).replace('{contact}',contact))),
      policySection('What we store',policyList([
        'Account details: name, email, and a password hash for local sign-in. On Cloudflare, Google sign-in stores only the Google account ID and verified email, never Google tokens.',
        'Research content: project questions, notebook pages and revisions, source links and notes, uploaded files, discussions, tasks, releases, reader contributions, and owner decisions.',
        'A single sign-in cookie, in-app notices, and optional notification emails.',
        'No analytics, advertising trackers, or third-party tracking scripts.'
      ])),
      policySection('Who can see it',policyList([
        'Private project content and uploaded files: only members of that project.',
        'Published editions include selected content, credits and the publisher’s name. '+(state.libraryPrivate?'Only signed-in members can currently read them.':'Anyone can read them.'),
        'Private contributions: the reader who sent the contribution and the project owner.',
        'Workspace admins: the account list (name, email, role, joined date, status, project count). Admin tools do not open private projects.',
        'The workspace operator controls the server, database, and backups and can access stored data for operations and support.'
      ])),
      policySection('Uploaded files',p('','Files are stored inside the workspace database and follow the same project and release rules. Each file can be up to 5 MB. Upload only files you have permission to store or share.')),
      policySection('Retention',p('','The operator reviews archived or inactive data after '+days+' days. Data is not deleted automatically. The Data retention page explains what is kept and how to ask for removal.')),
      policySection('Your choices',policyList([
        'Ask '+contact+' to correct or remove your account or project data.',
        'Withdrawing a release stops its public link, but copies others already saved cannot be recalled.',
        'Suspending an account blocks sign-in and ends active sessions while keeping the person’s work.'
      ])),
      policySection('Pilot notice',p('','Findingfold is a research pilot and has not had an independent security audit. Do not store participant records, regulated data, or secrets. Your institution should review this policy before real use.'))
    ]
  } else if (kind==='terms') {
    blocks=[
      policySection('Using this workspace',p('','By creating an account or using this Findingfold workspace, you agree to these terms. Use it only for lawful research and education, and follow your institution’s rules.')),
      policySection('Your content',p('','You keep ownership of the work you add. You give the workspace operator permission to store, display, back up, and process that content to run the service. Only upload material you have the right to use.')),
      policySection('Published releases',p('','Library readers can read, cite and copy published content. If the library opens to the public, anyone can access earlier releases. Withdrawal stops the public link but cannot retrieve copies already saved. Do not publish private personal data or secrets.')),
      policySection('Acceptable use',policyList([
        'Do not upload malware, illegal content, or material that violates privacy or research-ethics rules.',
        'Do not try to access projects, accounts, or files you are not allowed to see.',
        'Do not abuse, disrupt, or overload the workspace.',
        'Do not store participant records, regulated data, or secrets without operator and institutional approval.'
      ])),
      policySection('Operator actions',p('','The workspace operator may suspend accounts, withdraw releases, remove content, archive a project, or close the workspace to protect users or the service.')),
      policySection('Pilot and warranty',p('','Findingfold is a pilot provided as-is, without warranties. The operator will take reasonable care with backups, but is not liable for data loss, service interruption, or how others use public content.')),
      policySection('Changes',p('','The operator may update these terms as the pilot changes. The current version is always shown on this page.'))
    ]
  } else {
    blocks=[
      policySection('Review period',p('','The workspace operator is '+policy.operator+'. The retention review period is '+days+' days. After this period, the operator may review archived projects, suspended accounts, and inactive data and remove what is no longer needed.')),
      policySection('What is kept',policyList([
        'Active projects and their notebook pages, revisions, source links, uploaded files, discussions, tasks, and releases are kept while the workspace is active.',
        'Archived projects stay stored until the owner or operator removes them. Archiving does not delete anything.',
        'Withdrawn releases are hidden from the library but stay in the workspace history for the owner and audit trail.',
        'Suspended accounts stay stored and can be restored. Suspension does not delete work or memberships.',
        'Uploaded files stay with their source record until the operator removes the data. There is no automatic file deletion.'
      ])),
      policySection('Short-lived records',policyList([
        'Sign-in sessions expire after 7 days; signing out removes the current session.',
        'Invitations expire after 48 hours and work once.',
        'Password-reset links (Cloudflare email mode) expire after 30 minutes and work once.',
        'Rate-limit counters are kept in memory and reset when the service restarts.'
      ])),
      policySection('Backups',p('','The workspace operator controls backups. Copies may be kept on the server or off-site for disaster recovery. Deleted data can remain in backups until the backup rotation period ends. Cloudflare Durable Object storage is not a backup.')),
      policySection('Deletion requests',p('','Contact '+contact+' to ask for an account, project, file, or workspace to be removed. The operator will verify the request and remove what can be removed. Public copies, audit records, and backup copies may remain as described above.'))
    ]
  }
  const article=h('article',{class:'paper policy'},p('policy-lead',kind==='privacy'?'This page explains what this workspace stores, who can see it, and how to ask for changes.':kind==='terms'?'These terms explain what is expected when you use this workspace.':'These rules explain how long this workspace keeps different kinds of data and how removal works.'),...blocks.flat())
  setPage(titles[kind],div('reading',
    div('section-head',div('head-copy',kicker('Workspace policy'),heading(1,titles[kind]),p('muted','Run by '+policy.operator+updated)),
      link(state.user?'#/desk':'#/library','btn small-btn',icon('left'),state.user?'My projects':libraryLabel())),
    article,
    div('actions policy-links',
      kind!=='privacy'&&link('#/privacy','text-link','Privacy policy'),
      kind!=='terms'&&link('#/terms','text-link','Terms of use'),
      kind!=='retention'&&link('#/retention','text-link','Data retention'))))
}
function collegeSignIn() {
  const start='/api/auth/google/start'
  const button=btn('Continue with college Google',async event=>{
    const button=event.currentTarget
    button.disabled=true
    try {
      const {redirect}=await post(start,{})
      location.assign(redirect)
    } catch(err) {
      button.disabled=false
      tell(err.message)
    }
  },'btn primary')
  const domains=state.signupDomains.map(domain=>'@'+domain).join(' or ')
  return div('college-signin',button,p('hint',state.googleSignup
    ? domains?'Use your '+domains+' account.':'Use your college Google account.'
    : 'Use the Google account invited to this workspace.'))
}
function forgotPassword() {
  const panel=div('auth-panel',heading(1,'Forgot password?'),
    state.google&&p('muted','If you use Google, sign in with your college account.'),
    state.emailRecovery
      ? form([field('email','Account email',{type:'email',autocomplete:'email',maxlength:254})],
        'Send reset link',async ({email},_,el)=>{
          await post('/api/auth/password-reset/request',{email})
          const message=h('p',{role:'status',tabindex:'-1'},'If this email matches an account, a reset link will arrive shortly. Check your spam folder. The link expires in 30 minutes.')
          el.replaceWith(message)
          message.focus()
        })
      : p('muted','Email recovery is unavailable here. Ask your workspace administrator to reset your password.'),
    link('#/signin','text-link',icon('left'),'Back to sign in'))
  setPage('Forgot password',div('auth-grid',div('auth-art',plate()),panel))
}
function resetPassword(token) {
  if (!token) return forgotPassword()
  setPage('Reset password',div('auth-grid',
    div('auth-art',kicker('Findingfold  /  Research workspace'),heading(2,'Choose a new',h('br'),h('em',{},'password.')),plate()),
    div('auth-panel',heading(1,'Reset password'),p('muted','Use the link from your email within 30 minutes.'),
      form([field('password','New password',{type:'password',autocomplete:'new-password',minlength:12,maxlength:128,help:'Use 12–128 characters.'})],
        'Save new password',async data=>{
          await post('/api/auth/password-reset/confirm',{token,password:data.password})
          state.user=null
          location.replace('#/signin')
          tell('Password changed. Sign in again.')
        }),
      link('#/forgot','text-link','Request another link'),
      link('#/signin','text-link',icon('left'),'Back to sign in'))))
}
function auth(mode, next) {
  const setup=mode==='setup',login=mode==='signin',open=state.openSignup&&mode==='register'
  const returnQuery=next?'?next='+enc(next):''
  const name=setup?'Set up workspace':login?'Sign in':'Join workspace'
  const domainNote=state.signupDomains.length?' Allowed emails: '+state.signupDomains.map(domain=>'@'+domain).join(', ')+'.':''
  const text=setup?'Create the first administrator account for this installation.':login?'Use your workspace account to access private projects.':
    open?'Create an account with your email address.'+domainNote:'Use the email address and invitation code your workspace admin gave you.'
  const authForm=form([
    !login && field('name','Display name',{autocomplete:'name',maxlength:80,help:'Your name appears on releases you publish.'}),
    field('email','Email',{type:'email',autocomplete:'email',maxlength:254}),
    field('password','Password',{type:'password',autocomplete:login?'current-password':'new-password',minlength:login?1:12,maxlength:128,
      help:!login && 'Use 12–128 characters.'}),
    setup && field('setupKey','Setup key',{type:'password',autocomplete:'off',required:false,help:'Use your installation’s setup key. Leave blank only for local setup without a key.'}),
    mode==='register' && field('token',state.openSignup?'Invite code (optional)':'Invite code',{required:!state.openSignup,autocomplete:'off',spellcheck:'false',
      help:state.openSignup?(state.signupDomains.length?'Open signup is on for the allowed domains. Leave blank to join with an allowed email.':'Open signup is on. Leave blank to create an account, or enter an invite code.'):undefined})
  ],setup?'Create admin account':login?'Sign in':'Create account',async data=>{
    const {user}=await post('/api/auth/'+(login?'login':mode),data)
    state.user=user
    const target=next || state.next || '#/desk'
    state.next=null
    go(target)
  })
  setPage(name,div('auth-grid',
    div('auth-art',kicker('Findingfold  /  Research workspace'),heading(2,'One question,',h('br'),h('em',{},'many hands.')),plate()),
    div('auth-panel',heading(1,name),p('muted',text),login&&state.google&&collegeSignIn(),authForm,
      login&&link('#/forgot','text-link','Forgot password?'),
      !setup && p('footnote',login?(state.openSignup?'New here? ':'Have an invitation? '):'Already a member? ',
        link((login?'#/register':'#/signin')+returnQuery,'underline',login?(state.openSignup?'Create an account':'Join workspace'):'Sign in')),
      next && link(next,'text-link',icon('left'),'Back to release'),
      link('#/library','text-link',icon('left'),libraryLabel()))))
}

const releaseFilters={live:'With live releases',none:'No live releases'}
function catalogQuery(q,stage,offset,open=false) {
  const params=new URLSearchParams()
  if(open) params.set('open','1')
  if(q) params.set('q',q)
  if(Object.hasOwn(stages,stage)) params.set('stage',stage)
  if(Object.hasOwn(releaseFilters,stage)) params.set('releases',stage)
  if(offset) params.set('offset',offset)
  return params.size?'?'+params:''
}
function catalog({type,endpoint,initial,q,stage,nextOffset,open=false}) {
  const turn=state.serial
  const isDesk=type==='desk'
  let requestNumber=0, items=initial
  let query=q, currentStage=stage
  const results=div('entries')
  const more=btn('Load more',async()=>{
    if (nextOffset==null || !results.isConnected || turn!==state.serial) return
    const seq=++requestNumber
    more.disabled=true
    try {
      const data=await request(endpoint+catalogQuery(query,currentStage,nextOffset,open))
      if (seq!==requestNumber || !results.isConnected || turn!==state.serial) return
      const known=new Set(items.map(item=>item.id))
      items.push(...data[isDesk?'projects':'snapshots'].filter(item=>!known.has(item.id)))
      nextOffset=data.nextOffset
      render()
    } catch(err) {tell(err.message)}
    finally {more.disabled=false}
  },'btn small-btn','down')
  const summary=p('kicker')
  summary.setAttribute('role','status')
  const input=h('input',{type:'search',name:'q',value:q,placeholder:isDesk?'Search projects':open?'Search open questions':'Search releases','aria-label':isDesk?'Search projects':open?'Search open questions':'Search releases',maxlength:180})
  const options=choices=>Object.entries(choices).map(([key,value])=>h('option',{value:key,selected:key===stage},value))
  const selector=isDesk&&h('select',{name:'filter','aria-label':'Filter projects'},h('option',{value:''},'All projects'),
    h('optgroup',{label:'Publication'},options(releaseFilters)),
    h('optgroup',{label:'Research stage'},options(stages)))
  const clear=btn('Clear filters',()=>{input.value='';if(selector)selector.value='';run();input.focus()},'btn small-btn')
  const render=()=>{
    more.hidden=nextOffset==null
    summary.textContent=count(items.length,isDesk?'project':open?'question':'release')+(nextOffset==null?'':' shown')
    if (!items.length) {
      const filteredView=!!(query||currentStage)
      results.replaceChildren(filteredView ? empty('search','No matches','Try another search or clear your filters.',clear) :
        isDesk ? empty('book','Start with a question','Create a private project or ask a project owner to add you.') :
          open ? empty('book','No open questions yet','Authors can invite contributions by adding a next check when publishing.') :
          empty('book','No releases yet','Releases will appear here when project owners publish them.'))
    } else results.replaceChildren(...items.map(item=>isDesk?projectRow(item):open?questionRow(item):releaseRow(item)))
  }
  let delay
  async function run() {
    if (!results.isConnected || turn!==state.serial || location.hash!==state.hash) return
    clearTimeout(delay)
    const seq=++requestNumber
    query=input.value.trim()
    if (!isDesk) results.closest('.catalog').querySelectorAll('.discover-tabs a').forEach((a,i)=>{
      a.href='#/library'+catalogQuery(query,'',0,i===1)
    })
    currentStage=selector?.value || ''
    const suffix=catalogQuery(query,currentStage,0,open)
    const url=(isDesk?'#/desk':'#/library')+suffix
    history.replaceState(null,'',url)
    state.hash=url
    summary.textContent='Searching…'
    more.hidden=true
    results.setAttribute('aria-busy','true')
    try {
      const data=await request(endpoint+suffix)
      if (seq!==requestNumber || !results.isConnected) return
      items=data[isDesk?'projects':'snapshots']
      nextOffset=data.nextOffset
      render()
    } catch(err) {
      if (seq!==requestNumber) return
      summary.textContent='Search unavailable'
      results.replaceChildren(empty('search','Couldn’t search',err.message,btn('Retry',run,'btn small-btn')))
    } finally {
      if (seq===requestNumber) results.removeAttribute('aria-busy')
    }
  }
  input.addEventListener('input',()=>{ requestNumber++; more.hidden=true; clearTimeout(delay); delay=setTimeout(run,280) })
  selector&&selector.addEventListener('change',run)
  const search=h('form',{class:'search',role:'search',onsubmit:e=>{e.preventDefault();run()}},div('search-input',icon('search'),input),selector)
  render()
  return h('section',{class:'catalog'},div('section-head',!isDesk && heading(state.user?1:2,state.user?'Discover':'Published releases'),search),
    !isDesk&&h('nav',{class:'discover-tabs','aria-label':'Explore research'},
      [false,true].map(value=>h('a',{href:'#/library'+catalogQuery(query,'',0,value),
        'aria-current':value===open?'page':null},value?'Open questions':'All releases'))),
    open&&p('muted','Find a next step to investigate. Open a release to review the evidence and send the author a private response.'),
    div('list-caption',summary,!isDesk && span('tiny','Published')),results,more)
}
function projectRow(project) {
  const publication=project.snapshotCount ? count(project.snapshotCount,'live release') : 'No live releases'
  const meta=[count(project.memberCount,'member'),publication].join(' · ')
  const row=link(routeProject(project.id),'entry',spine(project.id),div('entry-main',
    div('inline',heading(2,project.title),stagePill(project.stage),project.archivedAt&&pill('Archived')),
    p('line-clamp',project.question),p('tiny',meta,' · Updated ',date(project.updatedAt))),icon('right'))
  return project.role==='owner' && project.pendingProposalCount>0 ?
    div('project-entry',row,link(routeProject(project.id,'releases','inbox'),'review-link',
      icon('chat'),count(project.pendingProposalCount,'awaiting review','awaiting review'))) : row
}
function releaseRow(release) {
  const meta=[release.author,count(release.documentCount,'document'),count(release.evidenceCount,'source')].filter(Boolean).join(' · ')
  return link(routeRelease(release.id),'entry',spine(release.id),div('entry-main',heading(state.user?2:3,release.title),
    release.summary&&p('line-clamp',release.summary),
    release.nextCheck&&p('entry-check',pill('Next check'),span('line-clamp',release.nextCheck)),
    p('tiny',meta)),
    span('row-date',date(release.publishedAt)),icon('upRight'))
}
function questionRow(item) {
  return link(routeRelease(item.id),'entry',spine(item.id),
    div('entry-main',heading(state.user?2:3,item.nextCheck),p('',item.title),
      p('tiny',item.author,' · ',date(item.publishedAt))),icon('right'))
}
function library(data,q,locked=false,open=false) {
  const content=[]
  if (!state.user) {
    const google=state.google&&!state.setupRequired
    content.push(div('hero',div('hero-copy',kicker(span('dot'),libraryLabel()),
      heading(1,'Explore campus research'),
      p('lead','A shared research workspace for students and faculty. Collect sources, write together and publish your findings.'),
      div('actions',google?collegeSignIn():link(authHref(),'btn primary',authText(),icon('right')),
        google?link('#/signin','text-link','Other sign-in options',icon('right')):
          !state.setupRequired&&link('#/register','text-link',state.openSignup?'Create an account':'Join with a code',icon('upRight')))),
      div('hero-plate',plate())))
  }
  if (!locked) content.push(catalog({type:'library',endpoint:'/api/snapshots',initial:data.snapshots,nextOffset:data.nextOffset,q,open}))
  setPage(libraryLabel(),...content)
}
function stagePill(stage) {
  return span('stage '+(Object.hasOwn(stages,stage)?stage:'question'),stages[stage] || stage)
}
function desk(data,q,stage) {
  setPage('My projects',div('desk-head',heading(1,'My projects'),btn('New project',()=>projectEditor(),'btn primary','plus')),
    catalog({type:'desk',endpoint:'/api/projects',initial:data.projects,nextOffset:data.nextOffset,q,stage}))
}
function sourceReference(source) {
  if (source===undefined) return null
  if (source===null) return p('muted','Source edition unavailable')
  return div('source-reference',kicker('Builds on'),
    link(routeRelease(source.id),'text-link',source.title,icon('right')),
    p('tiny',source.author,' · ',date(source.publishedAt)))
}
function projectEditor(project,source) {
  const editing=!!project
  const suggestion=source?.nextCheck
  const needsShortening=suggestion?.length>1000
  popup(editing?'Edit project':source?'Start a follow-up':'New project',form([
    sourceReference(source),
    needsShortening&&p('prose',suggestion),
    field('title','Project title',{maxlength:180,value:project?.title}),
    field('question','Research question',{type:'textarea',rows:3,maxlength:1000,value:project?.question??(needsShortening?'':suggestion),help:source&&'Use the suggested check to write your question in up to 1,000 characters.',placeholder:'What are you trying to find out?'}),
    field('description','Description (optional)',{required:false,type:'textarea',maxlength:5000,value:project?.description}),
    editing&&field('stage','Stage',{choices:stages,value:project.stage,help:'Changing the stage never publishes your work.'}),
    !editing&&p('hint',icon('lock'),' Only members you add will see this project.')
  ],editing?'Save changes':'Create project',async data=>{
    if (editing) {
      await patch(apiProject(project.id),data)
      done('Project updated.')
    } else {
      const res=await post('/api/projects',{...data,sourceEditionId:source?.id})
      done('Project created.',routeProject(res.project.id))
    }
  },{cancel:true}))
}

/* Project shell. The API is the authority on membership and all write permissions. */
const stances={supports:'Supports', challenges:'Challenges', context:'Context'}
function sectionTitle(title,description,action) {
  return div('section-head',div('head-copy',heading(2,title),description&&p('muted',description)),action)
}
function projectPage(data,tab,child) {
  const {project}=data
  const owner=project.role==='owner', archived=!!project.archivedAt
  const write=!archived&&(owner || project.role==='editor')
  const ctx={...data,owner,write,archived,base:apiProject(project.id),to:(key,id)=>routeProject(project.id,key,id)}
  const archive=()=>confirmAction(archived?'Reopen project?':'Archive project?',archived?
    'Members with editing access can make changes again. Contributions to existing public checks will resume.':
    'Keep the project and its releases, but pause edits, new releases and new contributions. Owners can still manage access, review existing contributions and withdraw releases.',
    archived?'Reopen project':'Archive project',async()=>{
      await request(ctx.base+'/archive',archived?'DELETE':'POST',{})
      done(archived?'Project reopened.':'Project archived.')
    },!archived)
  const projectNav=h('nav',{class:'tabs','aria-label':'Project sections'},
    Object.entries(tabs).map(([key,[title,symbol]])=>{
      const pending=key==='releases'&&owner&&project.pendingProposalCount>0?project.pendingProposalCount:null
      return h('a',{href:ctx.to(key),'aria-current':tab===key?'page':null,
        'aria-description':pending?count(pending,'private contribution awaiting review','private contributions awaiting review'):null},icon(symbol),title,
        pending&&h('span',{class:'tab-count','aria-hidden':'true'},pending))
    }))
  const summary=h('summary',{class:'btn small-btn','aria-label':'Project actions'},
    span('', 'Project actions'),icon('down'),span('project-more', '•••'))
  const actions=h('details',{class:'project-actions'},summary,
    h('div',{class:'account-menu',onclick:()=>{actions.open=false}},
      write&&btn('Edit project',()=>projectEditor(project),'menu-action','edit'),
      h('a',{href:ctx.base+'/export',class:'menu-action',download:''},icon('download'),'Export project as JSON'),
      owner&&btn(archived?'Reopen project':'Archive project',archive,archived?'menu-action':'menu-action red',archived?'back':'lock')))
  const published=data.snapshots.filter(item=>!item.withdrawnAt).length
  const top=div('project-head',
    div('project-toolbar',heading(1,project.title),actions),
    div('project-meta tiny',span('meta',icon('lock'),'Private project'),pill(project.role),
      archived?pill('Archived'):stagePill(project.stage),
      link(ctx.to('releases'),'text-link',published?count(published,'live release'):'No live releases')))
  const views={overview,notebook,evidence,discussion,tasks,people,releases}
  const content=views[tab](ctx,child)
  setPage(project.title+' / '+tabs[tab][0],top,projectNav,h('section',{class:'work'},
    archived&&div('archived-note',icon('lock'),p('',h('strong',{},'Archived project. '),'Workspace editing and new contributions are paused.')),content))
  const current=projectNav.querySelector('[aria-current]')
  if(current) projectNav.scrollLeft=Math.max(0,current.offsetLeft-projectNav.offsetLeft-36)
  if(tab==='releases' && child==='inbox' && owner) {
    const inbox=main.querySelector('#private-inbox')
    inbox?.focus({preventScroll:true})
    inbox?.scrollIntoView({block:'start'})
  }
  if(tab==='evidence'&&child) focusSource(child)
  if(tab==='people'&&child==='handoff') {
    const transfers=main.querySelector('#ownership-handoff')
    transfers?.focus({preventScroll:true})
    transfers?.scrollIntoView({block:'start'})
  }
}
function overview(ctx) {
  const {project,documents,evidence:sources,threads,tasks:allTasks,members,to,write,owner}=ctx
  const latestDocs=documents.slice().sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt)).slice(0,3)
  function module(tab,title,items,placeholder) {
    return h('section',{class:'module'},link(to(tab),'module-title',icon(tabs[tab][1]),heading(3,title),icon('right')),
      items.length?div('mini-list',items):p('muted',placeholder))
  }
  const counts=Object.keys(stances).map(key=>sources.filter(source=>source.stance===key).length)
  const openTasks=div('overview-tasks')
  function showOpenTasks() {
    const open=allTasks.filter(task=>task.status==='open').slice(0,3)
    openTasks.replaceChildren(...open.map(task=>h('label',{class:'mini-row task'},
      taskCheckbox(ctx,task,openTasks,()=>{
        showOpenTasks()
        const next=openTasks.querySelector('input') || openTasks.closest('.module').querySelector('a')
        next.focus({preventScroll:true})
      }),span('task-title',task.title))))
    if (!open.length) openTasks.append(p('muted',allTasks.length?'All tasks complete.':'No tasks yet. Agree on the next step with your team.'))
  }
  showOpenTasks()
  return div('overview',
    sourceReference(project.buildsOn),
    div('question-card',div('question-inner',kicker('Research question'),heading(2,project.question),
      project.description&&p('prose',project.description),
      div('actions',write && btn('New document',()=>documentEditor(ctx),'btn primary small-btn','plus'),
        write && btn('Add evidence',()=>evidenceEditor(ctx),'btn small-btn','link'),
        !write && link(to('notebook'),'btn small-btn','Read notebook',icon('right')))),plate(true)),
    owner&&project.pendingProposalCount>0&&div('review-notice',
      p('meta',icon('chat'),count(project.pendingProposalCount,'private contribution awaiting review','private contributions awaiting review')),
      link(to('releases','inbox'),'text-link','Open inbox',icon('right'))),
    div('modules',
      module('notebook','Recent documents',latestDocs.map(doc=>link(to('notebook',doc.id),'mini-row',span('',doc.title),span('tiny','v'+doc.revision))),
        'Draft your first document in the notebook. Each save keeps a revision.'),
      module('evidence','Evidence',sources.length?Object.entries(stances).map(([key,label],i)=>
        link(to('evidence',key),'mini-row',span('meta',span('dot '+key),label),span('number',counts[i]))):[],
        'Collect the sources that support or challenge your answer.'),
      module('tasks','Open tasks',[openTasks]),
      module('discussion','Discussion',threads.slice(0,3).map(thread=>link(to('discussion',thread.id),'mini-row',span('',thread.title),span('tiny',count(thread.comments.length,'reply','replies')))),
        'Open a thread for questions, feedback or a decision.')),
    div('overview-foot',link(to('people'),'text-link',icon('people'),count(members.length,'member')),
      span('tiny','Updated '+date(project.updatedAt,true))))
}
function missing(title,destination) {
  return empty('search',title,'This item is not available in this project.',link(destination,'btn small-btn','Go back'))
}
function notebook(ctx,id) {
  const {write,documents,to}=ctx
  const newDoc=write&&btn('New document',()=>documentEditor(ctx),'btn primary','plus')
  if (id) {
    const doc=documents.find(d=>String(d.id)===id)
    if (!doc) return missing('Document not found',to('notebook'))
    return div('reading',
      div('section-head',link(to('notebook'),'text-link',icon('left'),'Notebook'),
        div('actions',btn('Revision history',()=>historyPopup(ctx,doc),'btn small-btn','clock'),
          write&&btn('Edit document',()=>documentEditor(ctx,doc),'btn primary small-btn','edit'))),
      h('article',{class:'paper'},div('inline',pill('Revision '+doc.revision),span('tiny',byline(doc))),
        heading(2,doc.title),doc.body?p('prose',doc.body):p('muted','This document is blank.'),
        documentSources(doc.sourceIds,ctx.evidence,item=>link(ctx.to('evidence',item.id),'text-link',item.title,icon('right')))))
  }
  return [sectionTitle('Notebook','Write together. Every save creates a revision you can revisit.',newDoc),
    documents.length?div('entries',documents.map(doc=>link(to('notebook',doc.id),'entry',span('file-icon',icon('page')),
      div('entry-main',div('inline',heading(3,doc.title),pill('v'+doc.revision)),
        doc.body&&p('line-clamp',doc.body.slice(0,380)),p('tiny',byline(doc))),icon('right')))):
      empty('page','No documents yet',write?'Start with an outline, a method or a running field note.':'New documents will appear here.')]
}
function documentEditor(ctx,doc) {
  const editing=!!doc
  let revision=doc?.revision
  const conflict=div('conflict')
  const references=h('fieldset',{class:'reference-choices'})
  function showRefs(rows,selection) {
    const byId=new Map(rows.map(item=>[item.id,item]))
    const selected=new Set(selection)
    const ordered=[...selection.map(id=>byId.get(id)).filter(Boolean),...rows.filter(item=>!selected.has(item.id))]
    references.hidden=!ordered.length
    references.replaceChildren(h('legend',{},'Evidence references'),p('hint','Select the sources this revision relies on.'),...ordered.map(item=>{
      const choice=checkbox('sourceIds',item.id,[h('strong',{},item.title),span('tiny',stances[item.stance]||'Context')])
      choice.querySelector('input').checked=selected.has(item.id)
      return choice
    }))
  }
  showRefs(ctx.evidence,doc?.sourceIds || [])
  const body=field('body','Document text',{type:'textarea',rows:14,required:false,value:doc?.body,maxlength:120000,placeholder:'Start writing…'})
  const textarea=body.querySelector('textarea')
  const words=p('hint')
  const updateCount=()=>{words.textContent=count(textarea.value.trim().split(/\s+/u).filter(Boolean).length,'word')}
  updateCount()
  textarea.addEventListener('input',updateCount)
  const editor=form([
    field('title','Document title',{maxlength:180,value:doc?.title}),body,words,
    references,
    editing&&field('summary','Revision note (optional)',{required:false,maxlength:500,placeholder:'What changed?'}),conflict
  ],editing?'Save revision':'Create document',async (values,fields)=>{
    const endpoint=ctx.base+'/documents'
    const data={...values,sourceIds:fields.getAll('sourceIds')}
    let result
    try {
      result=editing?await patch(endpoint+'/'+enc(doc.id),{...data,baseRevision:revision}):await post(endpoint,data)
    } catch(err) {
      if (err.code!=='revision_conflict' || !editing) throw err
      const fresh=await request(ctx.base)
      const latest=fresh.documents.find(d=>d.id===doc.id)
      if (!latest) throw err
      showRefs(fresh.evidence,data.sourceIds)
      conflict.replaceChildren(heading(3,'Someone saved a newer revision.'),
        p('muted','Your draft is still above. Compare it with v'+latest.revision+' below, then merge any changes to the text and evidence references.'),
        h('details',{open:true},h('summary',{},'v'+latest.revision+' · '+latest.title),p('prose',latest.body),
          documentSources(latest.sourceIds,fresh.evidence,item=>span('',item.title))||p('hint','This revision has no evidence references.')),
        div('actions',copyButton(textarea.value,'Copy draft'),
          btn('I’ve merged v'+latest.revision,()=>{
            revision=latest.revision
            conflict.replaceChildren(p('hint','Your next save will create a revision based on v'+revision+'.'))
            editor.querySelector('.form-error').replaceChildren()
            textarea.focus()
          },'btn small-btn')))
      throw new Error('Review the newer revision before saving again.')
    }
    done(editing?'Revision saved.':'Document created.',ctx.to('notebook',result.document.id))
  },{cancel:true,className:'editor'})
  popup(editing?'Edit document · v'+revision:'New document',editor,true)
}
async function historyPopup(ctx,doc) {
  const body=div('history',p('muted','Loading revisions…'))
  const path=ctx.base+'/documents/'+enc(doc.id)
  popup('Revision history',body,true)
  try {
    const {revisions}=await request(path+'/revisions')
    if (!body.isConnected) return
    const sorted=revisions.slice().sort((a,b)=>b.revision-a.revision)
    body.replaceChildren(p('muted','Restoring a version creates a new revision. Earlier revisions stay intact.'),
      ...sorted.map((rev,i)=>h('details',{class:'history-item',open:i===0},
        h('summary',{},'v'+rev.revision+(i===0?' · Current':'')+' · '+date(rev.createdAt,true)),
        div('stack',p('tiny',rev.author,rev.summary?' · '+rev.summary:''),heading(3,rev.title),p('prose',rev.body),
          documentSources(rev.sourceIds,ctx.evidence,item=>link(ctx.to('evidence',item.id),'text-link',item.title,icon('right'))),
          ctx.write && i>0 && btn('Restore v'+rev.revision,()=>{
            popup('Restore v'+rev.revision+'?',form(p('muted','This copies “'+rev.title+'” into a new revision, preserving all current versions.'),
              'Restore version',async()=>{
                await post(path+'/restore',{revision:rev.revision,baseRevision:sorted[0].revision})
                done('Previous version restored as a new revision.')
              },{cancel:true}))
          },'btn small-btn','clock')))))
  } catch(err) {body.replaceChildren(p('form-error',err.message))}
}
function safeUrl(raw) {
  try {
    const url=new URL(raw)
    if (['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch { /* An invalid URL is shown as text only. */ }
  return null
}
function documentSources(ids,evidence,render) {
  if(!ids?.length)return null
  const refs=ids.map(id=>evidence.find(item=>item.id===id)).filter(Boolean)
  if(!refs.length)return null
  return h('section',{class:'references'},heading(3,'Evidence references'),
    h('ol',{},refs.map(item=>h('li',{},render(item)))))
}
function focusSource(id) {
  const target=main.querySelectorAll('.source-card')
  for(const card of target){
    if(card.id!=='source-'+id)continue
    card.focus({preventScroll:true})
    card.scrollIntoView({block:'nearest'})
    return
  }
}
function fileSize(bytes) {
  if(!bytes) return '0 B'
  if(bytes<1024) return bytes+' B'
  if(bytes<1024*1024) return (bytes/1024).toFixed(bytes<10240?1:0)+' KB'
  return (bytes/(1024*1024)).toFixed(1)+' MB'
}
function fileToBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>{const result=String(reader.result||'');resolve(result.slice(result.indexOf(',')+1))}
    reader.onerror=()=>reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(file)
  })
}
async function downloadEvidenceFile(item) {
  try {
    const {file}=await request(item.fileUrl)
    const raw=atob(file.data),bytes=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
    const href=URL.createObjectURL(new Blob([bytes],{type:file.type||'application/octet-stream'}))
    const a=h('a',{href,download:file.name,hidden:true})
    document.body.append(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(href),5000)
  } catch(err) { tell(err.message) }
}
function evidenceCard(item,publicView=false,showFullUrl=false) {
  const url=safeUrl(item.url)
  const stance=Object.hasOwn(stances,item.stance)?item.stance:'context'
  return h('article',{class:'source-card',id:'source-'+item.id,tabindex:'-1'},
    div('source-top',span('stance '+stance,span('dot '+stance),stances[stance]),!publicView&&span('tiny',byline(item))),
    heading(3,url?h('a',{href:url.href,target:'_blank',rel:'noopener noreferrer'},item.title,' ',icon('upRight')):item.title),
    url&&p('source-url',!showFullUrl?url.host:item.url),
    item.fileName&&div('source-file',btn('Download '+item.fileName+' ('+fileSize(item.fileSize)+')',()=>downloadEvidenceFile(item),'text-link','download')),
    item.note&&p('prose',item.note))
}
function evidence(ctx,filter) {
  const {write,evidence:items,to}=ctx
  const active=Object.hasOwn(stances,filter)?filter:''
  const selected=active?items.filter(x=>x.stance===active):items
  const filters=h('nav',{class:'filters','aria-label':'Evidence type'},Object.entries({'':'All',...stances}).map(([key,label])=>
    h('a',{href:to('evidence',key),'aria-current':key===active?'page':null},key&&span('dot '+key),label,
      span('count',key?items.filter(x=>x.stance===key).length:items.length))))
  return [sectionTitle('Evidence','Track how each source relates to your question.',write&&btn('Add evidence',()=>evidenceEditor(ctx),'btn primary','plus')),
    items.length>0&&filters,selected.length?div('sources',selected.map(item=>evidenceCard(item))):
      empty('link',active?'No sources in this category':'No evidence yet',active?'Select another category or return to all evidence.':'Add a source link or upload a file and note why it matters.')]
}
function evidenceEditor(ctx) {
  popup('Add evidence',form([
    field('title','Source title',{maxlength:180}),
    field('url','Source URL (optional with a file)',{required:false,type:'url',maxlength:2048,placeholder:'https://',help:'Use a public link without sign-in details, or upload a file below.'}),
    field('file','Upload file (optional)',{required:false,type:'file',accept:'.pdf,.png,.jpg,.jpeg,.webp,.gif,.csv,.tsv,.txt,.json,.xlsx,.xls,.zip',
      help:'PDF, image, dataset, Excel, or ZIP file up to 5 MB.'}),
    field('stance','How does this relate to your answer?',{choices:stances,value:'context'}),
    field('note','Research note (optional)',{required:false,type:'textarea',maxlength:5000,placeholder:'What did you learn from this source?'})
  ],'Save evidence',async values=>{
    const url=String(values.url||'').trim()
    const file=typeof File!=='undefined'&&values.file instanceof File&&values.file.size>0?values.file:null
    if (!url&&!file) throw new Error('Add a source URL or upload a file.')
    if (url&&!safeUrl(url)) throw new Error('Enter an HTTP or HTTPS link without a username or password.')
    if (file&&file.size>5*1024*1024) throw new Error('Files can be up to 5 MB.')
    const payload={title:values.title,url,stance:values.stance,note:values.note||''}
    if (file) payload.file={name:file.name,type:file.type||'',data:await fileToBase64(file)}
    await post(ctx.base+'/evidence',payload)
    done('Evidence added.',ctx.to('evidence'))
  },{cancel:true}))
}
function replyForm(ctx,id) {
  const key=ctx.to('discussion',id)
  const reply=field('body','Reply',{type:'textarea',maxlength:10000,rows:4,placeholder:'Write a reply…',
    value:replyDrafts.get(key)||'',help:'Unsent replies stay in this tab until you refresh, close it or sign out.'})
  reply.addEventListener('input',event=>{
    const value=event.target.value
    if (value) replyDrafts.set(key,value)
    else replyDrafts.delete(key)
  })
  return form(reply,'Post reply',async (data,_,el)=>{
    await post(ctx.base+'/threads/'+enc(id)+'/comments',data)
    if (replyDrafts.get(key)===data.body) replyDrafts.delete(key)
    if (el.isConnected && location.hash===key) done('Reply posted.')
  })
}
function discussion(ctx,id) {
  const {threads,write,to}=ctx
  if (id) {
    const thread=threads.find(item=>String(item.id)===id)
    if (!thread) return missing('Discussion not found',to('discussion'))
    return div('reading',link(to('discussion'),'text-link',icon('left'),'Discussion'),
      h('article',{class:'paper thread'},heading(2,thread.title),p('tiny',byline(thread)),p('prose',thread.body)),
      heading(3,count(thread.comments.length,'reply','replies')),
      div('comments',thread.comments.map(comment=>h('article',{class:'comment'},span('avatar',initials(comment.author)),
        div('',p('tiny',byline(comment)),p('prose',comment.body))))),
      write&&replyForm(ctx,id))
  }
  const create=()=>popup('New discussion',form([
    field('title','Thread title',{maxlength:180}),
    field('body','Message',{type:'textarea',maxlength:10000,rows:7})
  ],'Start discussion',async data=>{
    const result=await post(ctx.base+'/threads',data)
    done('Discussion started.',to('discussion',result.thread?.id))
  },{cancel:true}))
  return [sectionTitle('Discussion','Keep questions and decisions with the work.',write&&btn('New thread',create,'btn primary','plus')),
    threads.length?div('entries',threads.map(thread=>link(to('discussion',thread.id),'entry',span('file-icon',icon('chat')),
      div('entry-main',heading(3,thread.title),p('line-clamp',thread.body.slice(0,330)),p('tiny',byline(thread)),
        write&&replyDrafts.has(to('discussion',thread.id))&&pill('Unsent reply')),
      span('tiny',count(thread.comments.length,'reply','replies')),icon('right')))):
      empty('chat','No discussions yet','Start a thread to ask for feedback or document a decision.')]
}
function taskCheckbox(ctx,task,list,refresh) {
  const checked=task.status==='done'
  const box=h('input',{type:'checkbox',checked,disabled:!ctx.write||task.saving,'aria-label':(checked?'Reopen ':'Complete ')+task.title})
  box.addEventListener('change',async()=>{
    box.disabled=true
    task.saving=true
    const status=box.checked?'done':'open'
    try {
      await patch(ctx.base+'/tasks/'+enc(task.id),{status})
      task.status=status
    } catch(err) { tell(err.message) }
    finally { delete task.saving }
    if (!list.isConnected) return
    refresh()
    if (task.status===status) tell(status==='done'?'Task completed.':'Task reopened.')
  })
  box.taskId=task.id
  return box
}
function tasks(ctx) {
  const {tasks:items,write}=ctx
  const list=div('tasks')
  const counter=p('kicker')
  const render=()=>{
    const open=items.filter(task=>task.status==='open')
    counter.textContent=count(open.length,'open task')+' · '+(items.length-open.length)+' complete'
    list.replaceChildren(...[...open,...items.filter(t=>t.status==='done')].map(task=>{
      const checked=task.status==='done'
      const box=taskCheckbox(ctx,task,list,()=>{
        render()
        list.querySelectorAll('input').forEach(input=>{if(input.taskId===task.id)input.focus()})
      })
      return h('label',{class:'task'+(checked?' checked':'')},box,span('task-title',task.title),span('tiny',byline(task)))
    }))
  }
  render()
  const create=()=>popup('New task',form(field('title','Task title',{maxlength:180}),'Add task',async data=>{
    await post(ctx.base+'/tasks',data)
    done('Task added.')
  },{cancel:true}))
  return [sectionTitle('Tasks','Turn open questions into clear next steps.',write&&btn('New task',create,'btn primary','plus')),
    items.length?[counter,list]:empty('check','No tasks yet','Add a concrete next step for the team.')]
}

function people(ctx) {
  const {owner,members,base}=ctx
  const memberForm=(member)=>popup(member?'Change access':'Add member',form([
    member&&p('muted',member.name),
    field('email','Account email',{type:'email',value:member?.email,maxlength:254,readonly:!!member,
      help:!member&&'Use an existing workspace account. New researchers need to register with an admin invitation first.'}),
    field('role','Access',{choices:{viewer:'Viewer',editor:'Editor'},value:member?.role||'viewer',
      help:'Viewers can read and export. Editors can also change project content. Only the owner can manage access and publish.'})
  ],member?'Save access':'Add member',async data=>{
    if (!member && members.some(m=>m.email?.toLowerCase()===data.email.trim().toLowerCase())) {
      throw new Error('This person already has access. Use “Change access” to adjust their role.')
    }
    await post(base+'/members',data)
    done(member?'Access updated.':'Member added.')
  },{cancel:true}))
  const remove=member=>confirmAction('Remove member?','Remove '+member.name+' from this project? Their contributions will stay in the notebook.','Remove member',async()=>{
    await request(base+'/members/'+enc(member.userId),'DELETE',{})
    done('Member removed.')
  })
  return [sectionTitle('People','Only project members can see this workspace.',owner&&btn('Add member',()=>memberForm(),'btn primary','plus')),
    div('members',members.map(member=>div('person',span('avatar',initials(member.name)),
      div('person-name',h('strong',{},member.name,member.userId===state.user.id?' (you)':''),member.email&&p('tiny',member.email)),
      pill(member.role),owner&&member.role!=='owner'&&div('actions',btn('Change access',()=>memberForm(member),'btn small-btn'),
        btn('Remove',()=>remove(member),'btn plain small-btn red'))))),
    owner&&state.user.role==='admin'&&div('invite-tip',div('',heading(3,'New to this workspace?'),
      p('muted','Invite the researcher first. After they register, add them to this project.')),
      btn('Invite researcher',invite,'btn small-btn','people')),
    teamTransfers(ctx)]
}
function teamTransfers(ctx) {
  const path=ctx.base+'/transfers'
  const target=ctx.to('people','handoff')
  const eligible=ctx.members.filter(member=>member.role==='editor'||member.role==='viewer')
  const propose=()=>popup('Offer project ownership',form([
    p('muted','Ownership changes only if the recipient accepts. You’ll remain a project editor. The new owner will manage private contributions and decisions, including existing records.'),
    field('toUserId','Offer ownership to',{choices:{'':'Select a researcher',...Object.fromEntries(eligible.map(member=>
      [member.userId,member.name+(member.email?' · '+member.email:'')]))},value:'',help:'Choose an active project member.'}),
    field('reason','Reason for the handoff',{type:'textarea',rows:4,maxlength:2000,help:'This is private to the people involved.'})
  ],'Send ownership offer',async data=>{
    await post(path,data)
    done('Ownership offered. The researcher can respond in People.',target)
  },{cancel:true}))
  const titles={accepted:'Accept ownership',declined:'Decline offer',cancelled:'Cancel offer'}
  const resolve=(item,status)=>confirmAction(titles[status]+'?',status==='accepted'?
    'You’ll manage access, releases, and private contributions for this project, including open and previously decided contributions. '+item.fromName+' remains an editor. Existing research and contribution records stay in place.':
    'The current owner keeps their role. The offer will be recorded as '+status+'.',
    titles[status],async()=>{
      await patch(path+'/'+enc(item.id),{status})
      const message=status==='accepted'?'You’re now the project owner.':status==='declined'?'Ownership offer declined.':'Ownership offer cancelled.'
      done(message,target)
    },false)
  const render=items=>{
    const pending=items.some(item=>item.status==='pending')
    const states={pending:'Awaiting acceptance',accepted:'Accepted',declined:'Declined',cancelled:'Cancelled'}
    return [
      ctx.owner&&!pending&&eligible.length>0&&div('actions',btn('Offer ownership',propose,'btn small-btn','people')),
      !items.length&&p('muted',ctx.owner?(eligible.length?'No ownership offers yet.':'Add a project member before offering ownership.'):'If the owner offers ownership to you, it will appear here.'),
      items.map(item=>h('article',{class:'proposal-card'},
        div('source-top',heading(3,item.fromName,' → ',item.toName),
          span('stage '+(item.status==='accepted'?'published':item.status==='pending'?'question':'writing'),states[item.status]||item.status)),
        p('tiny','Offered '+date(item.createdAt,true),item.resolvedAt?' · Resolved '+date(item.resolvedAt,true):''),
        p('prose',item.reason),
        item.status==='pending'&&item.toUserId===state.user.id&&div('actions',
          btn('Accept ownership',()=>resolve(item,'accepted'),'btn primary small-btn','check'),
          btn('Decline offer',()=>resolve(item,'declined'),'btn plain small-btn')),
        item.status==='pending'&&ctx.owner&&item.fromUserId===state.user.id&&btn('Cancel offer',()=>resolve(item,'cancelled'),'btn small-btn')))
    ].flat().filter(Boolean)
  }
  return h('section',{class:'proposal-inbox',id:'ownership-handoff',tabindex:'-1','aria-label':'Ownership handoff'},
    sectionTitle('Ownership handoff','Offer the owner role to a project member. Transfers require their consent and do not change the research records.'),
    proposalPane(path,render,'Couldn’t load ownership offers. You can still manage project membership above.',{key:'transfers',label:'ownership offers'}))
}
function citationText(author,title,publishedAt,url='') {
  return author+'. ('+new Date(publishedAt).toISOString().slice(0,10)+'). '+title+'. Findingfold.'+(url?' '+url:'')
}
function releaseOptions(ctx) {
  const authors=[state.user.id], contributors=[]
  const names=new Map(ctx.members.map(member=>[member.id,member.name]))
  const credits=div('stack')
  const preview=p('citation')
  const picker=h('select',{'aria-label':'Project member to credit'})
  const addAuthor=btn('Add author',()=>addCredit(authors),'btn small-btn')
  const addContributor=btn('Add contributor',()=>addCredit(contributors),'btn small-btn')
  function addCredit(list) {
    if (!picker.value) return
    const id=picker.value
    list.push(id)
    renderCredits(id)
  }
  function renderCredits(focusId) {
    check.checked=false
    dialog.dataset.dirty='1'
    const rows=(ids,role)=>ids.map((id,i)=>{
      const action=(label,fn)=>h('button',{type:'button',class:'btn small-btn plain','aria-label':label+' '+names.get(id),
        onclick:()=>{fn();renderCredits(id)}},label)
      return h('div',{class:'actions','data-credit':id},span('strong',names.get(id)),span('tiny',role+(ids===authors?' '+(i+1):'')),
        ids===authors&&i>0&&action('Move up',()=>ids.splice(i-1,0,...ids.splice(i,1))),
        action('Remove',()=>ids.splice(i,1)))
    })
    credits.replaceChildren(...rows(authors,'Author'),...rows(contributors,'Contributor'))
    const available=ctx.members.filter(m=>!authors.includes(m.id)&&!contributors.includes(m.id))
    picker.replaceChildren(...available.map(m=>h('option',{value:m.id},m.name+' · '+m.email)))
    picker.parentElement.hidden=!available.length
    if (focusId) {
      const row=Array.from(credits.children).find(item=>item.dataset.credit===focusId)
      const target=row?.querySelector('button:last-child')||picker
      target.focus()
    }
    updateCitation()
  }
  const review=div('release-preview')
  const dependencies=div('reference-dependencies')
  dependencies.setAttribute('role','status')
  const documents=ctx.documents.map(doc=>{
    const blank=!doc.body.trim()
    const option=checkbox('documentIds',doc.id,[h('strong',{},doc.title),
      span('tiny',blank?'Empty draft · Add text before publishing.':'Revision '+doc.revision)])
    option.querySelector('input').disabled=blank
    return option
  })
  const evidence=ctx.evidence.map(item=>
    checkbox('evidenceIds',item.id,[h('strong',{},item.title),span('tiny',stances[item.stance]+' · '+(safeUrl(item.url)?.host||item.fileName||'Uploaded file'))]))
  const confirm=checkbox('confirmPublic','yes','I have permission to publish this material and list the selected people in this order.',true)
  const check=confirm.querySelector('input')
  const urlCheck=checkbox('confirmSourceParams','yes','I reviewed the full URLs and chose to publish their parameters and fragments.')
  const urlWarning=div('warning',p('hint','Some selected links contain a query or fragment. Check the complete URLs below for private identifiers.'),urlCheck)
  urlWarning.hidden=true
  const elements=[
    p('muted','Publish a fixed edition. Only selected work, credited names and the publisher’s name are shared.'),
    sourceReference(ctx.project.buildsOn),
    ctx.project.buildsOn&&p('hint','Publishing links this release from the source edition. Your workspace stays private.'),
    field('title','Release title',{maxlength:180}),
    field('summary','Release summary (optional)',{required:false,type:'textarea',rows:3,maxlength:3000}),
    field('nextCheck','What to check next (optional)',{required:false,type:'textarea',rows:3,maxlength:1200,
      help:'Give readers one concrete way to verify, challenge or extend this work. It will appear in the release.'}),
    ctx.snapshots.some(item=>!item.withdrawnAt)&&field('priorEditionId','Earlier edition (optional)',{required:false,value:'',
      choices:Object.fromEntries([['','No earlier edition'],...ctx.snapshots.filter(item=>!item.withdrawnAt).map(item=>[item.id,item.title+' · '+date(item.publishedAt)])]),help:'Link a correction or continuation. Earlier content stays frozen.'}),
    ctx.snapshots.some(item=>!item.withdrawnAt)&&field('changeNote','What changed and why? (required for follow-ups)',{required:false,type:'textarea',rows:2,maxlength:1400,help:'Readers can see this note. Do not include private submissions or reviewer identities.'}),
    h('fieldset',{},h('legend',{},'Authors and contributors'),
      div('stack',p('hint','Authors appear in citations in the order shown. Contributors are acknowledged separately.'),
        credits,div('field',picker,div('actions',addAuthor,addContributor)))),
    documents.length>0&&h('fieldset',{},h('legend',{},'Documents'),documents),
    evidence.length>0&&h('fieldset',{},h('legend',{},'Sources, including notes and links'),evidence),
    dependencies,
    review,urlWarning,
    div('field',p('strong','Citation preview'),preview),
    div('warning',p('strong','Published by '+state.user.name),
      p('hint',state.libraryPrivate?'Signed-in workspace members can read and copy this edition. It may become public if the library opens.':'Anyone can read and copy this edition.'),
      p('hint','Review full document text, source notes and URLs for private information. Withdrawing cannot remove copies already made.'),
      confirm)
  ]
  let selectionReady=false
  const requiredSources=docs=>new Set(docs.flatMap(doc=>doc.sourceIds || []))
  const missingSources=(docs,ids)=>[...requiredSources(docs)].filter(id=>!ids.includes(id))
  const el=form(elements,'Publish release',async (values,data)=>{
    const documentIds=data.getAll('documentIds'),evidenceIds=data.getAll('evidenceIds')
    if (!documentIds.length&&!evidenceIds.length) throw new Error('Select at least one document or source to publish.')
    const docs=ctx.documents.filter(d=>documentIds.includes(String(d.id)))
    if(missingSources(docs,evidenceIds).length) throw new Error('Select the required sources listed below the evidence choices, or remove the documents that reference them.')
    const documentRevisions=Object.fromEntries(docs.map(d=>[d.id,d.revision]))
    try {
      const {snapshot}=await post(ctx.base+'/snapshots',{title:values.title,summary:values.summary,nextCheck:values.nextCheck,priorEditionId:values.priorEditionId,changeNote:values.changeNote,
        authorIds:authors,contributorIds:contributors,documentIds,evidenceIds,documentRevisions,confirmPublic:values.confirmPublic==='yes',confirmSourceParams:values.confirmSourceParams==='yes'})
      done('Release published.',routeRelease(snapshot.id))
    } catch(err) {
      if (err.code==='revision_conflict') {
        check.checked=false
        throw new Error('A selected document changed. Nothing was published. Copy your release text, then reload to review the new revision.')
      }
      throw err
    }
  },{cancel:true})
  function refresh() {
    const ids=new FormData(el)
    const docIds=new Set(ids.getAll('documentIds')), sourceIds=new Set(ids.getAll('evidenceIds'))
    const docs=ctx.documents.filter(d=>docIds.has(d.id)), sources=ctx.evidence.filter(e=>sourceIds.has(e.id))
    const required=requiredSources(docs)
    const missing=missingSources(docs,sources.map(item=>item.id))
    selectionReady=docs.length+sources.length>0&&!missing.length
    dependencies.replaceChildren(...(required.size?[div('warning',
      p('strong',missing.length?'Sources still needed':'Referenced sources selected'),
      p('hint','These sources are required by the selected documents. Sources are never shared unless you select them.'),
      h('ul',{},[...required].map(id=>h('li',{},ctx.evidence.find(item=>item.id===id)?.title||'A referenced source',
        p('tiny',missing.includes(id)?'Not selected':'Selected')))))]:[]))
    const hasParams=sources.some(item=>{const url=safeUrl(item.url);return url&&(url.search||url.hash)})
    urlWarning.hidden=!hasParams
    const permission=urlCheck.querySelector('input');permission.required=hasParams;permission.checked=false
    review.replaceChildren(h('details',{open:hasParams},h('summary',{},'Preview selected content · '+(docs.length+sources.length)),
      div('preview-body stack',docs.map(d=>div('',heading(3,d.title),p('prose',d.body),
        documentSources(d.sourceIds,ctx.evidence,item=>span('',item.title)))),
        sources.map(item=>evidenceCard(item,true,true)),!docs.length&&!sources.length&&p('muted','Select a document or source above.'))))
  }
  function updateCitation() {
    const title=el.elements.namedItem('title').value.trim()
    preview.textContent=authors.length?citationText(authors.map(id=>names.get(id)).join(', '),title||'Release title',Date.now()):'Choose at least one author.'
    const prior=el.elements.namedItem('priorEditionId')
    const note=el.elements.namedItem('changeNote')
    if (prior && note) {
      note.required=!!prior.value
      prior.required=!!note.value.trim()
      note.setCustomValidity(prior.value&&!note.value.trim()?'Explain what changed in this edition.':'')
    }
    el.querySelector('[type=submit]').disabled=!title||!authors.length||!selectionReady||!check.checked||!el.checkValidity()
  }
  el.addEventListener('input',e=>{
    if (e.target!==check) check.checked=false
    if (['documentIds','evidenceIds'].includes(e.target.name)) refresh()
    updateCitation()
  })
  renderCredits()
  refresh()
  popup('Publish a release',el,true)
}
function releases(ctx) {
  const {owner,snapshots,base,archived}=ctx
  const canPublish=ctx.documents.length>0||ctx.evidence.length>0
  const withdraw=item=>confirmAction('Withdraw release?','“'+item.title+'” will leave the library and its link will stop working. This can’t remove copies readers already saved.','Withdraw release',async()=>{
    await request(base+'/snapshots/'+enc(item.id),'DELETE',{})
    done('Release withdrawn from the library.')
  })
  return [sectionTitle('Releases','Share a fixed edition without opening the private project.',owner&&!archived&&canPublish&&btn('Publish release',()=>releaseOptions(ctx),'btn primary','globe')),
    snapshots.length?div('entries',snapshots.map(item=>div('release-row',
      item.withdrawnAt?div('withdrawn',heading(3,item.title),p('tiny','Withdrawn '+date(item.withdrawnAt)),
        owner&&item.emergencyWithdrawalReason&&p('emergency-reason',h('strong',{},'Admin withdrawal: '),item.emergencyWithdrawalReason)):
        [releaseRow(item),owner&&btn('Withdraw',()=>withdraw(item),'btn small-btn plain red')]))):
        empty('globe','No releases yet',!owner?'Only the project owner can publish.':archived?'Reopen this project to publish a release.':canPublish?
          'Select the documents and sources you want readers to see.':'Add at least one document or source before publishing.'),
    owner&&proposalInbox(ctx)]
}
function proposalCard(proposal, mode, actions) {
  const url=safeUrl(proposal.url)
  const owner=mode==='owner', receipt=mode==='receipt'
  const title=receipt?(proposal.releaseAvailable && proposal.snapshotId ?
    link(routeRelease(proposal.snapshotId),'underline',proposal.releaseTitle) : 'Release withdrawn') : owner ? proposal.releaseTitle : 'Your contribution'
  const status=proposal.status==='accepted'?'Accepted':proposal.status==='declined'?'Declined':'Awaiting review'
  return h('article',{class:'proposal-card'},
    div('source-top',heading(3,title),
      span('stage '+(proposal.status==='accepted'?'published':proposal.status==='declined'?'writing':'question'),status)),
    p('tiny',owner?proposal.author+' · ':null,date(proposal.createdAt,true)),
    p('prose',proposal.body),
    url&&h('a',{class:'text-link',href:url.href,target:'_blank',rel:'noopener noreferrer'},'Supporting source: ',url.host,icon('upRight')),
    proposal.decision&&div('decision',h('strong',{},'Owner’s decision'),p('prose',proposal.decision),p('tiny',proposal.decidedBy,' · ',date(proposal.decidedAt,true))),
    actions)
}
function proposalPane(path, render, unavailable,{key='proposals',label='contributions'}={}) {
  const panel=div('proposal-panel')
  const entries=div('proposal-entries')
  const status=p('muted')
  status.setAttribute('role','status')
  let seq=0, items=[], offset=null
  const more=btn('Load more '+label,()=>load(false),'btn small-btn','down')
  async function refresh() {
    items=[]
    offset=null
    panel.replaceChildren(status)
    return load(true)
  }
  async function load(start) {
    const ticket=++seq
    status.textContent='Loading '+label+'…'
    panel.append(status)
    more.disabled=true
    panel.setAttribute('aria-busy','true')
    try {
      const {[key]:rows,nextOffset}=await request(path+(start?'':'?offset='+offset))
      if (ticket!==seq || !panel.isConnected) return
      const known=new Set(items.map(item=>item.id))
      items.push(...rows.filter(item=>!known.has(item.id)))
      offset=nextOffset
      entries.replaceChildren(...[render(items,refresh)].flat())
      panel.replaceChildren(entries)
      if (offset!=null) panel.append(more)
    } catch(err) {
      if (ticket!==seq || !panel.isConnected) return
      status.textContent=start?unavailable:'Couldn’t load more '+label+'.'
      if(start) panel.append(btn('Try again',refresh,'btn small-btn'))
    } finally {
      if(ticket===seq) {
        more.disabled=false
        panel.removeAttribute('aria-busy')
      }
    }
  }
  // Let the parent attach the pane before it receives the response.
  queueMicrotask(()=>{if(panel.isConnected)refresh()})
  return panel
}
function proposalInbox(ctx) {
  const path=ctx.base+'/proposals'
  const decide=(proposal,status)=>popup(status==='accepted'?'Accept contribution':'Decline contribution',form([
    p('muted','“'+proposal.releaseTitle+'” · '+proposal.author),
    p('muted','The contributor can see your display name and decision. It stays private and cannot be edited. Accepting a contribution is not peer review and does not change the published release.'),
    field('decision','Reason for your decision',{type:'textarea',rows:5,maxlength:2000})
  ],status==='accepted'?'Accept contribution':'Decline contribution',async data=>{
    await patch(path+'/'+enc(proposal.id),{status,decision:data.decision})
    done('Decision saved privately.',ctx.to('releases','inbox'))
  },{cancel:true,primary:status==='accepted'?'primary':'danger'}))
  const render=(items,refresh)=>items.length ? items.slice().sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')).map(item=>
    proposalCard(item,'owner',item.status==='pending'&&div('actions',
      btn('Accept',()=>decide(item,'accepted'),'btn small-btn','check'),
      btn('Decline',()=>decide(item,'declined'),'btn small-btn plain red')))) :
    empty('chat','No contributions yet','Invite readers to test something by adding a next check to a public release.')
  return h('section',{class:'proposal-inbox',id:'private-inbox','aria-label':'Private contributions',tabindex:'-1'},
    sectionTitle('Private contributions','Readers can send observations or evidence in reply to a published next check. The response and decision are not public.'),
    proposalPane(path,render,'Couldn’t load private contributions. You can still manage releases above.'))
}
async function notices() {
  const data=await request('/api/notifications')
  const mark=async(id)=>{
    await post('/api/notifications/'+(id||'read'),{})
    route()
  }
  const rows=data.notifications.map(item=>h('article',{class:'proposal-card'+(item.readAt?'':' unread')},
    div('source-top',heading(3,item.kind.replaceAll('_',' ')),!item.readAt&&pill('New')),
    p('prose',item.body),p('tiny',date(item.createdAt,true)),
    div('actions',item.href&&link(item.href,'text-link','Open',icon('right')),
      !item.readAt&&btn('Mark read',()=>mark(item.id),'btn small-btn'))))
  setPage('Notices',div('receipt-head',kicker('Private to you'),heading(1,'Notices'),
    p('lead','Responses to your contributions and work waiting on your review.')),
    data.unread?div('actions',btn('Mark all read',()=>mark(),'btn small-btn')):null,
    rows.length?div('proposal-entries',rows):empty('check','No notices yet','You will see updates here when a contribution is sent or decided.'))
}
function myContributions() {
  const render=items=>items.length?items.map(item=>proposalCard(item,'receipt')) :
    empty('chat','No contributions yet','If a release suggests something to check, you can send the project owner your observations and see their decision here.',
      link('#/library','btn small-btn','Browse releases',icon('right')))
  setPage('My contributions',div('receipt-head',kicker(icon('lock'),'Private to you'),
    heading(1,'My contributions'),p('lead','See what you shared with project owners and how they responded, even if a release is withdrawn.')),
    proposalPane('/api/contributions',render,'Couldn’t load your contributions. Nothing was changed.'))
}
function contribute(item) {
  const path='/api/snapshots/'+enc(item.id)+'/proposals'
  const returnTo=routeRelease(item.id)
  const paused=item.acceptingContributions===false
  const pausedNotice=()=>div('contribute',p('muted','New contributions are paused for this release.'))
  if(paused&&!state.user)return pausedNotice()
  if (!state.user) return div('contribute',
    p('muted','Have an observation or source to add? Sign in to send it privately to the project owner.'),
    link(authHref()+'?next='+enc(returnTo),'btn small-btn','Sign in to contribute',icon('right')))
  const submit=refresh=>popup('Send a private contribution',form([
    p('muted','The current project owner, and any future owner, can see your display name, text and link. Your contribution won’t appear in the public release.'),
    field('body','Observation or proposed check',{type:'textarea',rows:6,maxlength:10000,
      placeholder:'What did you try or observe? What should the team verify?'}),
    field('url','Supporting source URL (optional)',{type:'url',maxlength:2048,required:false,placeholder:'https://'}),
    checkbox('confirmShare','yes','Share this with the project owner, including anyone who takes over the project. I understand I cannot edit it after sending.',true)
  ],'Send privately',async data=>{
    if(data.url&&!safeUrl(data.url))throw new Error('Use an HTTP or HTTPS link without a username or password.')
    try {
      await post(path,{body:data.body,url:data.url,confirmShare:data.confirmShare==='yes'})
    } catch(err) {
      if (err.code==='proposal_exists') throw new Error('A contribution from this account already exists for this release. Copy any text you want to keep, then close this window and refresh the page.')
      throw err
    }
    closePopup()
    tell('Contribution sent privately.')
    refresh()
  },{cancel:true}))
  const render=(items,refresh)=>items.length?items.map(item=>proposalCard(item,'submitter')):paused?pausedNotice():div('contribute',
    btn('Contribute privately',()=>submit(refresh),'btn small-btn','chat'),
    p('hint','Send an observation to the project owner.'))
  return h('div',{class:'release-contributions'},proposalPane(path,render,'Private contributions are unavailable right now.'))
}
function emergencyWithdraw(item) {
  const confirmation=checkbox('confirmEmergency','yes','Remove this release from the library and disable its public link.',true)
  popup('Emergency withdrawal',form([
    kicker('Administrator action'),
    heading(3,item.title),
    p('muted','This withdraws the public edition immediately. The private workspace stays intact, and no copies readers already saved are removed. The project owner can see your reason.'),
    field('reason','Reason for withdrawing this release',{type:'textarea',rows:4,maxlength:2000}),
    confirmation
  ],'Withdraw public release',async data=>{
    await post('/api/admin/releases/'+enc(item.id)+'/withdraw',{reason:data.reason,confirmEmergency:data.confirmEmergency==='yes'})
    done('Release withdrawn from the library.','#/library')
  },{cancel:true,primary:'danger'}))
}
function publicRelease(item) {
  const url=location.origin+'/'+routeRelease(item.id)
  const citation=citationText(item.author,item.title,item.publishedAt,url)
  const content=div('public-content')
  const index=h('nav',{class:'contents','aria-label':'Release sections'})
  function part(title,id,body) {
    const target=h('section',{class:'release-part',id,tabindex:'-1'},body)
    index.append(btn(title,()=>{target.focus({preventScroll:true});target.scrollIntoView({block:'start'})},'contents-item'))
    content.append(target)
  }
  const editionCard=(edition,label)=>div('source-card',kicker(label),
    link(routeRelease(edition.id),'text-link',edition.title,icon('right')),
    edition.bridged?p('hint','Linked through edition history.'):edition.changeNote?p('prose',edition.changeNote):null)
  if (item.priorEdition || item.followUpEditions?.length) part('Edition history','editions',[
    heading(2,'Edition history'),div('edition-list',
      item.priorEdition&&editionCard(item.priorEdition,'Earlier edition'),
      (item.followUpEditions||[]).map(edition=>editionCard(edition,'Newer edition')))])
  const margin=h('aside',{class:'reading-margin'})
  if (item.nextCheck) {
    const canStart=state.user&&item.acceptingContributions
    margin.append(h('section',{id:'next-check'},heading(2,'What to check next'),p('prose',item.nextCheck),
      canStart&&div('start-study',btn('Start a follow-up',()=>projectEditor(null,item),'btn primary','plus'),
        p('hint','Create your own private project linked to this edition.')),
      contribute(item)))
  }
  margin.append(h('details',{class:'section-index'},h('summary',{},'In this release'),index))
  if (item.followUpStudies?.length) margin.append(h('section',{},heading(2,'Follow-up studies'),
    item.followUpStudies.map(study=>div('study-link',link(routeRelease(study.id),'text-link',study.title,icon('right')),
      p('tiny',study.author,' · ',date(study.publishedAt))))))
  item.documents.forEach((doc,i)=>part(doc.title,'doc-'+i,[kicker('Document '+String(i+1).padStart(2,'0')+' / Revision '+doc.revision),heading(2,doc.title),p('prose',doc.body),
    documentSources(doc.sourceIds,item.evidence,source=>h('a',{href:routeRelease(item.id)+'?source='+enc(source.id),class:'text-link',
      onclick:event=>{if(!(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)){event.preventDefault();focusSource(source.id)}}},source.title,icon('right')))]))
  if (item.evidence.length) part('Evidence','sources',[heading(2,'Evidence'),div('sources',item.evidence.map(entry=>evidenceCard(entry,true)))])
  part('Cite this release','cite',[heading(2,'Cite this release'),p('citation',citation),
    div('actions',copyButton(citation,'Copy citation'),citationDownload(item,url))])
  setPage(item.title,div('section-head release-tools',link('#/library','text-link',icon('left'),libraryLabel()),
    div('actions',copyButton(url),btn('Print / PDF',()=>window.print(),'btn small-btn','download'),
      state.user?.role==='admin'&&btn('Emergency withdrawal',()=>emergencyWithdraw(item),'btn small-btn plain red','lock'))),
    div('release-head',kicker(icon('globe'),state.libraryPrivate?'Campus release':'Public release'),heading(1,item.title),item.summary&&p('prose',item.summary),
      p('byline',item.author,' · ',date(item.publishedAt),' · ',count(item.documents.length,'document'),' · ',count(item.evidence.length,'source')),
      item.contributors?.length>0&&p('tiny','Contributors: '+item.contributors.join(', ')),
      item.publishedBy&&item.publishedBy!==item.author&&p('tiny','Published by '+item.publishedBy)),
    ...(item.buildsOn===undefined?[]:[sourceReference(item.buildsOn)]),
    div('reader-grid',margin,content))
}

async function route() {
  if (dialog.open) {
    if (!canDismiss()) {
      history.replaceState(null,'',state.hash || location.pathname)
      return
    }
    closePopup()
  }
  state.hash=location.hash
  const turn=++state.serial
  const active=()=>turn===state.serial
  main.setAttribute('aria-busy','true')
  const pending=setTimeout(()=>{
    if (active()) {
      main.replaceChildren(p('loading','Opening…'))
      main.firstChild.setAttribute('role','status')
    }
  },450)
  try {
    const [session,config]=await Promise.all([request('/api/session'),request('/api/auth/config')])
    if (!active()) return
    if (state.user?.id!==session.user?.id || !session.user) replyDrafts.clear()
    state.user=session.user
    state.setupRequired=session.setupRequired
    state.emailRecovery=config.emailRecovery===true
    state.google=config.google===true
    state.openSignup=config.openSignup===true
    state.googleSignup=config.googleSignup===true
    state.libraryPrivate=config.libraryPrivate===true
    state.signupDomains=Array.isArray(config.signupDomains)?config.signupDomains:[]
    const [path,query]=location.hash.slice(1).split('?')
    const params=new URLSearchParams(query)
    const q=(params.get('q')||'').slice(0,180)
    const stage=Object.hasOwn(stages,params.get('stage'))?params.get('stage'):
      Object.hasOwn(releaseFilters,params.get('releases'))?params.get('releases'):''
    const next=params.get('next') || ''
    const returnTo=/^#\/release\/[a-zA-Z0-9_-]{1,128}$/.test(next)?next:''
    let [view,id,tab,child]=path.split('/').filter(Boolean).map(decodeURIComponent)
    const defaultView=state.user?'desk':'library'
    if(!view) view=defaultView
    if (!state.user && ['desk','projects','contributions','admin'].includes(view)) {
      state.next=location.hash
      view=state.setupRequired?'setup':'signin'
    }
    if (!state.user && state.libraryPrivate && view==='release') {
      state.next=location.hash
      view=state.setupRequired?'setup':'signin'
    }
    if (['signin','register','setup'].includes(view)) {
      if (state.user) view='desk'
      else if (state.setupRequired) view='setup'
      else if (view==='setup') view='signin'
    }
    nav(view==='projects'?'desk':view==='release'?'library':view)
    if (view==='forgot') return forgotPassword()
    if (view==='reset') return resetPassword(params.get('token') || '')
    if (['privacy','terms','retention'].includes(view)) return policyPage(view)
    if (view==='admin') {
      if (state.user?.role!=='admin') throw Object.assign(new Error('Only workspace admins can open the admin dashboard.'),{status:403})
      return adminPage()
    }
    if (['signin','register','setup'].includes(view)) return auth(view,returnTo)
    if (view==='contributions') return myContributions()
    if (view==='notifications') return notices()
    if (view==='library' || view==='desk') {
      const isDesk=view==='desk'
      if (!isDesk && !state.user && state.libraryPrivate) {
        if (active()) library(null,q,true)
        return
      }
      const open=!isDesk&&params.get('open')==='1'
      const data=await request((isDesk?'/api/projects':'/api/snapshots')+catalogQuery(q,isDesk?stage:'',0,open))
      if (active()) isDesk?desk(data,q,stage):library(data,q,false,open)
      return
    }
    if (id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      if (view==='release') {
        const {snapshot}=await request('/api/snapshots/'+enc(id))
        if (active()) {
          publicRelease(snapshot)
          const source=params.get('source')
          if (source) focusSource(source)
        }
        return
      }
      if (view==='projects') {
        const data=await request(apiProject(id))
        if (active()) projectPage(data,Object.hasOwn(tabs,tab)?tab:'overview',child)
        return
      }
    }
    throw Object.assign(new Error('Check the link or return to the library.'),{status:404})
  } catch(err) {
    if (active()) failure(err)
  } finally {clearTimeout(pending)}
}
window.addEventListener('hashchange',route)
window.addEventListener('pageshow',e=>{if(e.persisted)route()})
route()
