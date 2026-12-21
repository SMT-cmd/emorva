export const maximumVotes = 1000;
export const qualifier = 1500;
export const amounts = [1, 10, 100, 500, maximumVotes];
export function qualification<T extends {votes:number}>(entry:T) {
 const needed=Math.max(0,qualifier-entry.votes);
 return {...entry,qualified:needed===0,needed};
}
