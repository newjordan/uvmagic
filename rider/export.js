import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { layouts } from './atlas.js';
import { finish } from './sculpt.js';

// GLB viewers that do not implement material variants see Monument. The
// selector is application code, not a glTF animation. Never change the live
// renderer's UV bindings, even if the camera moves during the export.
export async function exportStatue(statue) {
  const copy=statue.clone();
  copy.name='White Oak';
  copy.scale.setScalar(.01);
  copy.position.y=2;
  for(const mesh of copy.children) {
    mesh.material=mesh.material.clone();
    mesh.material.name=mesh.name;
    if(finish[mesh.name][0]!=='plain') mesh.material.map=layouts[0].texture;
  }
  const exporter=new GLTFExporter();
  const extension='KHR_materials_variants';
  const alternatives=new Map();
  exporter.register(writer=>({
    beforeParse() {
      writer.extensionsUsed[extension]=true;
      writer.json.extensions ??= {};
      writer.json.extensions[extension]={variants:layouts.map(({name})=>({name}))};
    },
    async writeMaterialAsync(material,def) {
      if (!material.map) return;
      const mappings=[];
      for(let i=1;i<layouts.length;i++) {
        const variant=structuredClone(def);
        variant.name+=` · ${layouts[i].name}`;
        const index=await writer.processTextureAsync(layouts[i].texture);
        variant.pbrMetallicRoughness.baseColorTexture={index,texCoord:i};
        mappings.push({material:writer.json.materials.push(variant)-1,variants:[i]});
      }
      alternatives.set(material,mappings);
    },
    writeMesh(mesh,def) {
      const extra=alternatives.get(mesh.material);
      if(!extra) return;
      const p=def.primitives[0];
      p.extensions ??= {};
      p.extensions[extension]={mappings:[{material:p.material,variants:[0]},...extra]};
    },
  }));
  const bytes=await exporter.parseAsync(copy,{binary:true});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([bytes],{type:'model/gltf-binary'}));
  link.download='white-oak.glb';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
