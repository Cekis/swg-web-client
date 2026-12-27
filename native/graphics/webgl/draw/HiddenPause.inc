// HiddenPause.inc (HIDDEN-02): skip scene draws in hidden and unfocused pages ([Direct3d9] hiddenPause, default on).
//
// The game asks before each picture. True: leave this one out; the wait that present() would have done is done here,
// so the loop goes on at up to 60 rounds a second with network, game time, sound and chat, and does not spin.
// Textures and buffers still arrive while nothing is drawn. Each round therefore sends them off and leaves a marker, as a
// picture does, and the limit of FrameGate.h holds for them too.
// must: the picture is needed (loading: the world is entered by drawing it round the player), limited as before.
// The copy way (HIDDEN-04; browsers that cannot suspend the game, such as Firefox): markers never change there, because
// the game never returns to the event loop. So each round reads one pixel back, which waits for the card as the copy of
// a picture does, and then the game thread sleeps until its next round is due or the page is shown.
static bool hiddenPause=true;
static double hiddenRound=0;
static void hiddenSync();   // State.inc
static void contextEvents(); // begin() and present() normally deliver these events
// work: what goes to the card between pictures (Demand.inc: pictures asked for, and the care for those that wait).
static bool hiddenRest(bool must,void(*work)()){
 if(!hiddenPause||must||!swg_frame_hidden())return false;
 // A suspended transfer can receive a loss/restore event. Service it even without a periodic draw.
 contextEvents();
 if(!g.handle||g.lost||g.scene||g.target||g.lock)return false;
 work();
 if(!SwgScreen::direct){
  hiddenSync();
  double const rest=hiddenRound+1000/60.-emscripten_get_now();
  if(rest>0)swg_frame_hold(rest);
  hiddenRound=emscripten_get_now();
  return true;
 }
 gate.submitted();
 glFlush();
 if(!swg_frame_yield())return false;
 gate.settle();
 return true;
}
