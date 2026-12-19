// Keep the five initially hidden drawings out of the homepage HTML.
// Render the very same Astro components used in the full project sheets.
import { experimental_AstroContainer as Container } from 'astro/container';
import { previewIds } from '../../../components/figures/ids';
import { figures } from '../../../components/figures';
import css from '../../../styles/global.css?raw';

export function getStaticPaths(){
  return previewIds
    .map(id=>({params:{id}}));
}

export async function GET({params:{id}}:ReturnType<typeof getStaticPaths>[number]){
  const container=await Container.create();
  const body=await container.renderToString(figures[id],{props:{labelledby:id}});
  const ink=css.split('\n').filter(line=>/^\.(d-|arrowhead)/.test(line)).join('\n');
  const graphic=body.slice(body.indexOf('<svg'),body.lastIndexOf('</svg>')+6)
    .replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace(/ aria-labelledby="[^"]+"/,'')
    .replace(/(<svg[^>]+>)/,`$1
      <style>
        :root { --bg:#fafaf7; --bg-2:#ebede9; --fg:#141816; --fg-3:#464d48; --target:#a8267a;
          --font-sans:Arial,sans-serif; --font-math:serif; }
        @media(prefers-color-scheme:dark) {
          :root {--bg:#111513; --bg-2:#171b19; --fg:#e7eae6; --fg-3:#adb5af; --target:#f06ee0}
        }
        ${ink}
      </style>
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="arrowhead" d="M0 0L10 5L0 10z"/></marker></defs>`);
  return new Response(graphic,{headers:{'Content-Type':'image/svg+xml'}});
}
