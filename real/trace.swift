// trace <shader.metal> <scene.bin> <cameras.bin>: writes one linear RGBA float frame per camera record to stdout
import Metal
import Foundation
func fail(_ m:String)->Never { FileHandle.standardError.write((m+"\n").data(using:.utf8)!);exit(1) }
let a=CommandLine.arguments
guard a.count==4 else { fail("usage: trace shader.metal scene.bin cameras.bin") }
guard let dev=MTLCreateSystemDefaultDevice(),dev.supportsRaytracing,let q=dev.makeCommandQueue() else { fail("This graphics card has no Metal ray tracing.") }
let ps:MTLComputePipelineState
do { let lib=try dev.makeLibrary(source:String(contentsOfFile:a[1],encoding:.utf8),options:nil);ps=try dev.makeComputePipelineState(function:lib.makeFunction(name:"pt")!) } catch { fail("\(error)") }
let VERT=48,CAM=208,PASS=8
guard let sc=try? Data(contentsOf:URL(fileURLWithPath:a[2])),let cams=try? Data(contentsOf:URL(fileURLWithPath:a[3])),sc.count>0,cams.count>=CAM else { fail("cannot read the scene or the cameras") }
guard let vb=sc.withUnsafeBytes({dev.makeBuffer(bytes:$0.baseAddress!,length:sc.count)}) else { fail("not enough memory for the scene") }
let g=MTLAccelerationStructureTriangleGeometryDescriptor();g.vertexBuffer=vb;g.vertexStride=VERT;g.triangleCount=sc.count/(VERT*3);g.opaque=true
let ad=MTLPrimitiveAccelerationStructureDescriptor();ad.geometryDescriptors=[g]
let sz=dev.accelerationStructureSizes(descriptor:ad),acc=dev.makeAccelerationStructure(size:sz.accelerationStructureSize)!,scr=dev.makeBuffer(length:sz.buildScratchBufferSize,options:.storageModePrivate)!
var cb=q.makeCommandBuffer()!;let ae=cb.makeAccelerationStructureCommandEncoder()!;ae.build(accelerationStructure:acc,descriptor:ad,scratchBuffer:scr,scratchBufferOffset:0);ae.endEncoding();cb.commit();cb.waitUntilCompleted()
let hd=cams.subdata(in:192..<200).withUnsafeBytes{Array($0.bindMemory(to:UInt32.self))},W=Int(hd[0]),H=Int(hd[1]),ob=dev.makeBuffer(length:W*H*16)!
var sum=[Float](repeating:0,count:W*H*4)
for f in 0..<cams.count/CAM {
  var c=cams.subdata(in:f*CAM..<(f+1)*CAM);let np=max(1,Int(c.subdata(in:200..<204).withUnsafeBytes{$0.load(as:UInt32.self)})/PASS),k=1/Float(np);for i in 0..<W*H*4{sum[i]=0}
  for p in 0..<np { // small batches, so the screen stays usable
    c.replaceSubrange(200..<204,with:withUnsafeBytes(of:UInt32(PASS)){Data($0)});c.replaceSubrange(204..<208,with:withUnsafeBytes(of:UInt32(f*1000+p+1)){Data($0)})
    cb=q.makeCommandBuffer()!;let e=cb.makeComputeCommandEncoder()!;e.setComputePipelineState(ps);c.withUnsafeBytes{e.setBytes($0.baseAddress!,length:CAM,index:0)};e.setBuffer(vb,offset:0,index:1);e.setAccelerationStructure(acc,bufferIndex:2);e.setBuffer(ob,offset:0,index:3)
    e.dispatchThreads(MTLSize(width:W,height:H,depth:1),threadsPerThreadgroup:MTLSize(width:8,height:8,depth:1));e.endEncoding();cb.commit();cb.waitUntilCompleted();if let er=cb.error{fail("\(er)")}
    let o=ob.contents().bindMemory(to:Float.self,capacity:W*H*4);for i in 0..<W*H*4{sum[i]+=o[i]*k}
  }
  sum.withUnsafeBytes{FileHandle.standardOutput.write(Data($0))}
}
