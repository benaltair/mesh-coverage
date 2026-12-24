type NativePage=Document&{
  webkitFullscreenElement?:Element|null
  webkitExitFullscreen?:()=>void
}
type NativeTarget=HTMLElement&{
  webkitRequestFullscreen?:()=>void
  webkitRequestFullScreen?:()=>void
}

export function fullscreenElement(page:NativePage=document){
  return page.fullscreenElement??page.webkitFullscreenElement??null
}
export async function enterFullscreen(element:NativeTarget){
  // Run inside the original click handler. Calling this after an effect or
  // a timer loses the user activation that Safari needs for fullscreen.
  if(typeof element.requestFullscreen==='function'){
    try{
      await element.requestFullscreen({navigationUI:'hide'})
      return true
    }catch{
      try{await element.requestFullscreen();return true}
      catch{ /* Check the older WebKit path below. */ }
    }
  }
  const legacy=element.webkitRequestFullscreen??element.webkitRequestFullScreen
  if(legacy){
    try{legacy.call(element);return true}catch{ /* No native presentation. */ }
  }
  return false
}
export function leaveFullscreen(page:NativePage=document){
  if(!fullscreenElement(page))return
  if(typeof page.exitFullscreen==='function')void page.exitFullscreen().catch(()=>{})
  else page.webkitExitFullscreen?.()
}

export function standalone(){
  return !!(navigator as Navigator&{standalone?:boolean}).standalone||
    matchMedia('(display-mode: standalone)').matches
}
export function appleTouch(){
  return /iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
}
