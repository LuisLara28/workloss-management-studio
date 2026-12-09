import {describe,it,expect} from 'vitest';
import {labelGeometry,labelIndex} from '@/components/charts/value-label-geometry';
describe('chart label geometry',()=>{
 it('reads a viewBox and preserves the bar center',()=>{expect(labelGeometry({viewBox:{x:10,y:30,width:20,height:15}},false,'$100')).toMatchObject({cx:20,cy:38});});
 it('places the rate above the point and guards invalid data',()=>{expect(labelGeometry({x:20,y:30},true,'2.7%')).toMatchObject({cx:20,cy:16});expect(labelGeometry({},true,'2.7%')).toBeNull();expect(labelGeometry({x:10,y:20},false,'')).toBeNull();expect(labelIndex({index:2})).toBe(2);});
});
