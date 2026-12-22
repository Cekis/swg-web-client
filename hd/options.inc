							hdQuality='main.comp.hdQuality'
							sliderHdResolution='main.comp.hdResolution.slider'
							sliderHdTexture='main.comp.hdTexture.slider'
							sliderHdShadowMap='main.comp.hdShadowMap.slider'
							sliderHdWater='main.comp.hdWater.slider'
							sliderHdMirrorSize='main.comp.hdMirrorSize.slider'
							sliderHdRipple='main.comp.hdRipple.slider'
							sliderHdMirrorTime='main.comp.hdMirrorTime.slider'
							hdImage='main.comp.hdImage'
							hdLighting='main.comp.hdLighting'
							hdStandard='main.comp.hdStandard'
							sliderHdSharpness='main.comp.hdSharpness.slider'
							sliderHdExposure='main.comp.hdExposure.slider'
							sliderHdShadowLift='main.comp.hdShadowLift.slider'
							sliderHdSaturation='main.comp.hdSaturation.slider'
							sliderHdContrast='main.comp.hdContrast.slider'
							sliderHdLut='main.comp.hdLut.slider'
							sliderHdContact='main.comp.hdContact.slider'
							sliderHdSun='main.comp.hdSun.slider'
							sliderHdCaster='main.comp.hdCaster.slider'
							sliderHdAerial='main.comp.hdAerial.slider'
							sliderHdSky='main.comp.hdSky.slider'
							sliderHdBounce='main.comp.hdBounce.slider'
							comboHdPreset='main.comp.hdPreset.combo'
							checkHdFiles='main.comp.hdFiles.checkbox'
							checkHdPause='main.comp.hdDownload.checkbox'
===
								<Page MaximumSize='16384,43' MinimumSize='0,43' Name='hdPreset' Visible='false' PackSize='a,f' ScrollExtent='481,43' Size='481,43'>
									<ComboBox BackgroundOpacity='0.70' ButtonMargin='2,2,2,0' ButtonStyle='/Styles.New.buttons.combo_arrow.style' ButtonWidth='10' DataSource='ds' DropDownHeight='160' ListStyle='/Styles.list.combo.style_all' Location='160,1' MinimumSize='0,19' Name='combo' Tooltip='Sets supported Graphics and Terrain options. OK saves startup choices. Cancel restores earlier values. Custom follows manual edits. Audio, camera effects and haptics stay unchanged.' PackSize='a' RStyleDefault='/Styles.New.combo.combo1.rs_default' ScrollbarStyle='/Styles.scrollbar.default.vHud3.style' ScrollbarWidth='13' ScrollExtent='320,19' Size='320,19' TextboxMargin='0,1,0,0' TextboxStyle='/Styles.textbox.combo.Style_new' />
									<DataSource Name='ds'>
										<Data Name='Economy' Text='Economy' />
										<Data Name='Balanced' Text='Balanced' />
										<Data Name='High' Text='High' />
										<Data Name='Ultra' Text='Ultra' />
										<Data Name='Cinematic' Text='Cinematic' />
										<Data Name='Custom' Text='Custom' />
									</DataSource>
									<Text Font='bold_12' LocalText='Graphics + Terrain' MaxLines='1' MinimumSize='0,19' Name='label' PackSize='f,f' PalText='header' ScrollExtent='155,19' Size='155,19' TextColor='#97FFFF'>Graphics + Terrain</Text>
								<Text Font='bold_12' Name='hint' LocalText='Live preview   /   Restart for output, textures and terrain lighting' Location='0,22' Size='481,20' ScrollExtent='481,20' MaxLines='1' TextColor='#FFD390' Tooltip='Sets supported Graphics and Terrain options. OK saves startup choices. Cancel restores earlier values. Custom follows manual edits. Audio, camera effects and haptics stay unchanged.'>Live preview   /   Restart for output, textures and terrain lighting</Text>
								</Page>
								<Page MaximumSize='16384,20' MinimumSize='0,20' Name='hdFiles' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Checkbox Color='#96F4FC' LocalText='HD models and textures' LocalTooltip='Downloads the HD files in the background while you play with the original ones. They are used from the next start, once all of them are there. Clear the box to cancel. Finished files stay on disk.' MaximumSize='16384,20' MinimumSize='0,19' Name='checkbox' OnDisable='opacity=0.25' OnEnable='opacity=1.0' PackSize='f,f' PalColor='text1' ScrollExtent='260,19' Size='260,19' Style='/Styles.New.Checkbox2.Style' Tooltip='Downloads the HD files in the background while you play with the original ones. They are used from the next start, once all of them are there. Clear the box to cancel. Finished files stay on disk.'>HD models and textures</Checkbox>
									<Text Font='bold_12' Location='270,0' MaxLines='1' Name='state' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='207,20' Size='207,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='A change applies at the next start of the game.' />
								</Page>
								<Page MaximumSize='16384,20' MinimumSize='0,20' Name='hdDownload' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Checkbox Color='#96F4FC' LocalText='Pause the download' LocalTooltip='Stops the download until you clear this box. Finished files are kept.' MaximumSize='16384,20' MinimumSize='0,19' Name='checkbox' OnDisable='opacity=0.25' OnEnable='opacity=1.0' PackSize='f,f' PalColor='text1' ScrollExtent='260,19' Size='260,19' Style='/Styles.New.Checkbox2.Style' Tooltip='Stops the download until you clear this box. Finished files are kept.'>Pause the download</Checkbox>
									<Text Font='bold_12' Location='270,0' MaxLines='1' Name='state' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='207,20' Size='207,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Size of the HD files and free space on the disk that keeps them. The download needs 10 GB to stay free.' />
								</Page>
								<Text Font='bold_12' LocalText='HD   /   Output     -     Restart for resolution and textures' Location='6,2' MaxLines='1' MaximumSize='16384,22' MinimumSize='0,22' Name='hdQuality' PackSize='a,f' PalText='header' ScrollExtent='481,22' Size='481,22' TextAlignmentVertical='Center' TextColor='#97FFFF' Visible='false'>HD   /   Output     -     Restart for resolution and textures</Text>
								<Page Location='6,28' MaximumSize='16384,20' MinimumSize='0,20' Name='hdResolution' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Game resolution' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Restart to apply the selected dimensions. MP shows millions of pixels per frame. Profile uses your configured size.'>Game resolution</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='4' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Restart to apply the selected dimensions. MP shows millions of pixels per frame. Profile uses your configured size.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Restart to apply the selected dimensions. MP shows millions of pixels per frame. Profile uses your configured size.' />
								</Page>
								<Page Location='6,52' MaximumSize='16384,20' MinimumSize='0,20' Name='hdTexture' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Texture limit' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Restart to apply the maximum texture edge. The cost shows the maximum area of a square texture in millions of texels. Smaller assets stay at their original size.'>Texture limit</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='3' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Restart to apply the maximum texture edge. The cost shows the maximum area of a square texture in millions of texels. Smaller assets stay at their original size.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Restart to apply the maximum texture edge. The cost shows the maximum area of a square texture in millions of texels. Smaller assets stay at their original size.' />
								</Page>
								<Page Location='6,76' MaximumSize='16384,20' MinimumSize='0,20' Name='hdShadowMap' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Shadow map' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Changes the shadow grid immediately. A larger grid sharpens edges and costs more memory and processing time.'>Shadow map</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='4' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Changes the shadow grid immediately. A larger grid sharpens edges and costs more memory and processing time.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Changes the shadow grid immediately. A larger grid sharpens edges and costs more memory and processing time.' />
								</Page>
								<Page Location='6,100' MaximumSize='16384,20' MinimumSize='0,20' Name='hdWater' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Water reflections' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Stock uses the original water path. Screen uses visible scenery. Screen + sky adds sky lighting. Filtered smooths reflection noise and refraction. At 4K it adds about 32 MiB. Scene mirror renders nearby scenery again for more accurate reflections on flat water. It costs additional CPU and GPU time.'>Water reflections</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='4' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Stock uses the original water path. Screen uses visible scenery. Screen + sky adds sky lighting. Filtered smooths reflection noise and refraction. At 4K it adds about 32 MiB. Scene mirror renders nearby scenery again for more accurate reflections on flat water. It costs additional CPU and GPU time.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Stock uses the original water path. Screen uses visible scenery. Screen + sky adds sky lighting. Filtered smooths reflection noise and refraction. At 4K it adds about 32 MiB. Scene mirror renders nearby scenery again for more accurate reflections on flat water. It costs additional CPU and GPU time.' />
								</Page>
								<Page Location='6,124' MaximumSize='16384,20' MinimumSize='0,20' Name='hdMirrorSize' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Mirror resolution' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Maximum scene mirror size relative to the output. Area compares with 960 px. High settings need more GPU time and memory.'>Mirror resolution</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='5' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Maximum scene mirror size relative to the output. Area compares with 960 px. High settings need more GPU time and memory.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Maximum scene mirror size relative to the output. Area compares with 960 px. High settings need more GPU time and memory.' />
								</Page>
								<Page Location='6,148' MaximumSize='16384,20' MinimumSize='0,20' Name='hdRipple' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Reflected ripples' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Scene mirror only. Set to zero for still reflections. High values can break thin reeds and posts into fragments.'>Reflected ripples</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='100' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Scene mirror only. Set to zero for still reflections. High values can break thin reeds and posts into fragments.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Scene mirror only. Set to zero for still reflections. High values can break thin reeds and posts into fragments.' />
								</Page>
								<Page Location='6,172' MaximumSize='16384,20' MinimumSize='0,20' Name='hdMirrorTime' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Reflection reuse' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='145,20' Size='145,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Scene mirror only. Zero refreshes every frame. A stationary camera can reuse a reflection for two more frames within this limit.'>Reflection reuse</Text>
									<Sliderbar Location='154,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='142,14' Size='142,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='90' />
									<Text Font='bold_12' Location='299,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='98,20' Size='98,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' Tooltip='Scene mirror only. Zero refreshes every frame. A stationary camera can reuse a reflection for two more frames within this limit.' />
									<Text Font='bold_12' Location='400,0' MaxLines='1' Name='cost' PackLocation='fff,nfn' PackSize='f,f' ScrollExtent='77,20' Size='77,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#FFD390' Tooltip='Scene mirror only. Zero refreshes every frame. A stationary camera can reuse a reflection for two more frames within this limit.' />
								</Page>
								<Text Font='bold_12' LocalText='HD   /   Color and detail     -     Live' Location='6,196' MaxLines='1' MaximumSize='16384,22' MinimumSize='0,22' Name='hdImage' PackSize='a,f' PalText='header' ScrollExtent='481,22' Size='481,22' TextAlignmentVertical='Center' TextColor='#97FFFF' Visible='false'>HD   /   Color and detail     -     Live</Text>
								<Page Location='6,222' MaximumSize='16384,20' MinimumSize='0,20' Name='hdSharpness' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Sharpness (CAS)' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Enhance fine edges. Reduce this if outlines look harsh.'>Sharpness (CAS)</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='100' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,246' MaximumSize='16384,20' MinimumSize='0,20' Name='hdExposure' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Exposure' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust scene brightness in stops. Zero leaves exposure unchanged.'>Exposure</Text>
									<Sliderbar Location='159,3' LowerLimit='-200' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='200' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,270' MaximumSize='16384,20' MinimumSize='0,20' Name='hdShadowLift' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Shadow lift' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Reveal detail in dark areas.'>Shadow lift</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='54' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,294' MaximumSize='16384,20' MinimumSize='0,20' Name='hdSaturation' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Saturation' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust color intensity. 100% preserves the original saturation.'>Saturation</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='200' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,318' MaximumSize='16384,20' MinimumSize='0,20' Name='hdContrast' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Scene contrast' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Change the separation of light and dark tones.'>Scene contrast</Text>
									<Sliderbar Location='159,3' LowerLimit='50' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='160' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,342' MaximumSize='16384,20' MinimumSize='0,20' Name='hdLut' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Color grade (LUT)' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Mix the scene color grade into the image.'>Color grade (LUT)</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='100' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Text Font='bold_12' LocalText='HD   /   Lighting and atmosphere     -     Live' Location='6,366' MaxLines='1' MaximumSize='16384,22' MinimumSize='0,22' Name='hdLighting' PackSize='a,f' PalText='header' ScrollExtent='481,22' Size='481,22' TextAlignmentVertical='Center' TextColor='#97FFFF' Visible='false'>HD   /   Lighting and atmosphere     -     Live</Text>
								<Page Location='6,392' MaximumSize='16384,20' MinimumSize='0,20' Name='hdContact' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Contact shading (AO)' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Darken creases and the places where objects meet.'>Contact shading (AO)</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='150' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,416' MaximumSize='16384,20' MinimumSize='0,20' Name='hdSun' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Sun contact shadows' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust short shadows along the direction of sunlight.'>Sun contact shadows</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='65' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,440' MaximumSize='16384,20' MinimumSize='0,20' Name='hdCaster' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Cast shadows' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust the strength of shadows cast by objects.'>Cast shadows</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='60' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,464' MaximumSize='16384,20' MinimumSize='0,20' Name='hdAerial' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Aerial perspective' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust the atmospheric haze on distant surfaces.'>Aerial perspective</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='150' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,488' MaximumSize='16384,20' MinimumSize='0,20' Name='hdSky' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Sky response' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust the influence of the sky on outdoor lighting.'>Sky response</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='100' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Page Location='6,512' MaximumSize='16384,20' MinimumSize='0,20' Name='hdBounce' PackSize='a,f' ScrollExtent='481,20' Size='481,20' Visible='false'>
									<Text Font='bold_12' LocalText='Indirect bounce' Location='4,0' MaxLines='1' Name='label' PackLocation='nfn,nfn' PackSize='f,f' PalText='text1' ScrollExtent='151,20' Size='151,20' TextAlignmentVertical='Center' TextColor='#96F4FC' Tooltip='Adjust reflected light in shaded areas.'>Indirect bounce</Text>
									<Sliderbar Location='159,3' LowerLimit='0' Name='slider' PackLocation='nfn,nfn' PackSize='a,f' ScrollExtent='239,14' Size='239,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='150' />
									<Text Font='bold_12' Location='402,0' MaxLines='1' Name='value' PackLocation='fff,nfn' PackSize='f,f' PalText='header' ScrollExtent='74,20' Size='74,20' TextAlignment='Right' TextAlignmentVertical='Center' TextColor='#97FFFF' />
								</Page>
								<Text Font='bold_12' LocalText='Graphics and camera' Location='6,536' MaxLines='1' MaximumSize='16384,22' MinimumSize='0,22' Name='hdStandard' PackSize='a,f' PalText='header' ScrollExtent='481,22' Size='481,22' TextAlignmentVertical='Center' TextColor='#97FFFF' Visible='false'>Graphics and camera</Text>
